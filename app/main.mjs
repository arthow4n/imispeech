import { forLanguage } from './checkpoint.mjs'
import { measure } from './acoustics.mjs'
import { portion } from './clips.mjs'
import { feedback, timing } from './feedback.mjs'
import { primeWorker, warmup, recognize } from './speech.mjs'
import { capture, microphoneProblem } from './capture.mjs'
import { decode, loadClip, rate } from './import.mjs'
import { createPlayer } from './player.mjs'
import { library, length } from './library.mjs'
import { importer } from './add.mjs'
import { provenance, details } from './credits.mjs'

const $ = id => document.getElementById(id)
let catalog, pack, clip, reference, referenceStats, loading
let cancelMic, recording = '', error = '', hideWords = false
let neighborTimer
let engine, engineError = ''
const spoken = new Map()
const playback = createPlayer(() => {
  catalog.listened()
  prepare(pack.locale).catch(()=>{})
},message => { error = message; render() })

function privacy() {
  const mb = forLanguage(new Intl.Locale(pack.locale).language).downloadMB
  const ready = engine?.ready && engine.locale === pack.locale
  $('privacyText').textContent = ready
    ? 'Recordings stay on this device. Recognition can mishear either voice.'
    : 'First use loads about '+mb+' MB for speech recognition. Recordings stay here.'
  $('retryEngine').hidden = !engineError || !!clip.take?.error || !!clip.error
}

function prepare(locale) {
  if (engine?.locale === locale) return engine.job
  const token = engine = {locale,ready:false}
  engineError = ''
  $('engine').hidden = false
  $('engine').textContent = 'Preparing on-device speech…'
  privacy()
  const meter = $('engineProgress')
  meter.removeAttribute('value')
  meter.hidden = false
  token.job = warmup(locale,(message,fraction) => {
    if (engine !== token) return
    $('engine').textContent = message
    if (fraction === undefined) meter.removeAttribute('value')
    else meter.value = fraction
  }).then(() => {
    if (engine !== token) return
    token.ready = true
    meter.hidden = true
    $('engine').textContent = ''
    $('engine').hidden = false
    privacy()
  }).catch(e => {
    if (engine === token) {
      meter.hidden = true
      engine = null
      engineError = e.message
      $('engine').textContent = engineError
      privacy()
    }
    throw e
  })
  return token.job
}
$('retryEngine').onclick = () => prepare(pack.locale).catch(()=>{})

function controls() {
  const busy = Boolean(recording)
  const ready = Boolean(reference)
  for (const id of ['listen','mine','pair','context','speed','seek']) $(id).disabled = busy || !ready
  for (const id of ['browse','add','choose','following','previous','source','restore','retryTake'])
    $(id).disabled = busy
  $('library').inert = busy
  $('record').disabled = !ready || Boolean(microphoneProblem()) || recording === 'saving'
  $('record').classList.toggle('listening',recording === 'live')
  $('level').hidden = recording !== 'live'
  $('record').querySelector('use').setAttribute('href',recording === 'live' ? '#stop' : '#mic')
  $('recordLabel').textContent = ({
    waiting:'Cancel',live:'Stop',saving:'Finishing…'
  })[recording] || (clip.take ? 'Try again' : 'Record my take')
}

function marked(id,text,parts) {
  const node = $(id)
  node.lang = pack.locale
  if (!parts) {
    node.textContent = text
    return
  }
  node.replaceChildren(...parts.map(part => {
    if (!part.changed) return document.createTextNode(part.text)
    const mark = document.createElement('mark')
    mark.textContent = part.text
    return mark
  }))
}
function render() {
  const take = clip.take
  const shown = take?.text ? take : clip.previous
  let result
  if (clip.text && shown?.text) {
    try { result = feedback(clip.text,shown.text,pack.locale) }
    catch { error = 'This passage has too many words to align. Try a shorter one.' }
  }
  controls()
  privacy()
  const previous = shown && shown !== take
  const expected = clip.text || clip.error || clip.progress || 'Preparing the reference…'
  $('expected').className = !clip.text ? (clip.error ? 'error' : 'pending') : expected.length > 76 ? 'long' : ''
  marked('expected',expected,result?.reference)
  $('expected').hidden = hideWords && Boolean(clip.text) && !shown
  $('show').hidden = !$('expected').hidden
  $('reveal').setAttribute('aria-pressed',$('expected').hidden)
  $('reveal').setAttribute('aria-label',$('expected').hidden ? 'Show words' : 'Hide words')
  $('reveal').querySelector('use').setAttribute('href',$('expected').hidden ? '#hide' : '#eye')
  $('reveal').hidden = !clip.text || !!shown
  $('retryRef').hidden = !clip.error
  $('retryRef').textContent = !reference ? 'Retry audio' : 'Retry transcription'
  $('refStatus').textContent = provenance(pack,clip)
  $('refLength').textContent = length(clip)
  $('voiceTitle').textContent = previous || (recording && shown) ? 'Last result' : 'Your take'
  $('mine').hidden = !take
  $('pair').hidden = !take?.samples || !!recording
  $('takeLength').textContent = take?.samples && !previous ? (take.samples.length/rate).toFixed(1)+' s' : ''
  $('heard').hidden = !shown?.text
  marked('heard',shown?.text || '',result?.take)
  $('observation').hidden = !result
  $('observation').textContent = result?.summary || ''
  const time = !previous && (!result || result.groups.length === 0 || take?.stats?.clipped)
    ? timing(referenceStats,take?.stats) : ''
  $('timing').hidden = !time
  $('timing').textContent = time
  $('retryTake').hidden = !take?.error
  $('restore').hidden = !previous || !take?.error
  $('prompt').hidden = !reference || !!take || !!recording || !!error || !!microphoneProblem()
  $('activity').textContent = (!reference && !clip.error ? 'Loading audio…' : '') || ({
    waiting:'Waiting for microphone access…',
    live:'Listening… Pause to finish or tap Stop.',
    saving:'Preparing replay…'
  })[recording] || take?.progress || ''
  $('errors').textContent = error || microphoneProblem() || take?.error || ''
  $('engine').hidden = !!engineError && (clip.error === engineError || take?.error === engineError)
}

// For untimed material, prepare the next two labels while the learner is
// reading. Only one neighboring clip may run at a time. Stop scheduling when
// a take starts, the user leaves the page or the selection changes.
function anticipate() {
  clearTimeout(neighborTimer)
  if (!pack.imported || !pack.samples || !clip.text || !engine?.ready || engine.locale !== pack.locale || recording ||
      document.hidden || clip.take?.inFlight || $('importer').open) return
  const position = pack.clips.indexOf(clip)
  const neighbor = pack.clips.slice(position+1,position+3)
    .find(item => !item.text && !item.error && !item.inFlight)
  if (!neighbor) return
  const job = loading
  neighborTimer = setTimeout(() => {
    if (job !== loading || recording || document.hidden || clip.take?.inFlight || $('importer').open) return
    transcribe(neighbor,portion(pack.samples,rate,neighbor),true,true)
  },1250)
}

async function transcribe(target, samples, isReference, background = false) {
  if (target.inFlight) return
  const session = isReference ? target : clip
  const task = loading
  const locale = pack.locale
  const refresh = () => {
    if (clip === session && (isReference || target === session.take)) render()
  }
  target.inFlight = true
  target.error = ''
  target.progress = isReference ? 'Finding the words…' : engine?.ready
    ? 'Transcribing this take…' : 'Your take is ready to replay.'
  refresh()
  try {
    await prepare(locale)
    if (isReference ? task !== loading && clip !== session : target !== session.take) return
    const result = await recognize(samples,locale,() => {
      target.progress = isReference ? 'Transcribing the reference…' : 'Transcribing this take…'
      refresh()
    })
    target.text = result.text
    target.source = 'Machine transcript'
    if (isReference) catalog.refresh()
    else if (session.take === target) session.previous = null
  } catch (e) {
    target.error = e.message
    if (/timed out|could not start|download failed/i.test(e.message) && engine?.locale === locale) {
      engine = null
      engineError = e.message
      $('engine').textContent = engineError
    }
  } finally {
    target.inFlight = false
    target.progress = ''
    refresh()
    if ((task === loading || clip === session) && (!background || target.text)) anticipate()
  }
}

async function choose(collection,index,play = false) {
  if (recording) return
  const selected = collection.clips[index]
  if (selected === clip && reference) {
    if (play) playback.playReference()
    return
  }
  clearTimeout(neighborTimer)
  loading?.abort()
  const job = loading = new AbortController()
  const timer = setTimeout(() => job.abort(),45000)
  pack = collection
  clip = selected
  clip.error = ''
  error = ''
  reference = referenceStats = null
  playback.setReference(null)
  catalog.select(pack,index)
  render()
  try {
    const loaded = await loadClip(pack,clip,job.signal)
    if (loading !== job) return
    reference = loaded.reference
    referenceStats = measure(reference,rate)
    playback.setReference(reference,loaded.around)
    playback.setTake(clip.take?.samples || clip.take?.blob)
    clip.error = ''
    render()
    if (!clip.text) transcribe(clip,reference,true)
    else anticipate()
    if (play) playback.playReference()
  } catch {
    if (loading !== job) return
    clip.error = 'Could not load this recording. Check your connection and retry.'
    error = clip.text ? clip.error : ''
    render()
  } finally {
    clearTimeout(timer)
  }
}

function remember(take) {
  if (clip.take?.text) clip.previous = clip.take
  clip.take = take
  spoken.delete(clip)
  spoken.set(clip,take)
  if (spoken.size > 16) {
    const oldest = spoken.keys().next().value
    oldest.take = oldest.previous = null
    spoken.delete(oldest)
  }
  playback.setTake(take.samples || take.blob)
}

function stopFailure(message) {
  recording = ''
  cancelMic = null
  error = message
  render()
}

async function finish(blob) {
  recording = 'saving'
  cancelMic = null
  render()
  let pcm
  try { pcm = await decode(await blob.arrayBuffer()) }
  catch {
    remember({blob, error:'The recording is playable, but could not be decoded for recognition.'})
    recording = ''
    render()
    return
  }
  const stats = measure(pcm,rate)
  if (!stats) return stopFailure('No clear sound was captured. Move closer and try again.')
  const samples = portion(pcm,rate,stats.padded).slice()
  const take = {samples,stats}
  remember(take)
  recording = ''
  transcribe(take,samples,false)
}

const meter = Array.from({length:5},() => $('level').appendChild(document.createElement('i')))
$('record').onclick = () => {
  if (recording === 'waiting') {
    cancelMic?.(true)
    stopFailure('')
    return
  }
  if (recording === 'live') {
    recording = 'saving'
    cancelMic?.()
    render()
    return
  }
  if (!reference || recording) return
  playback.stop()
  clearTimeout(neighborTimer)
  error = ''
  recording = 'waiting'
  render()
  const levels = []
  cancelMic = capture(reference.length/rate,{
    begin(auto) {
      recording = 'live'
      render()
      if (!auto) $('activity').textContent = 'Recording… Tap Stop when you finish.'
      catalog.listened()
      prepare(pack.locale).catch(()=>{})
    },
    tick(elapsed,rms) {
      $('recordLabel').textContent = 'Stop · '+elapsed.toFixed(1)+' s'
      levels.unshift(Math.max(.18,Math.min(1,Math.sqrt(rms*9))))
      if (levels.length > 5) levels.pop()
      meter.forEach((bar,i) => bar.style.setProperty('--amplitude',levels[i] || .18))
    },
    finish,
    fail:stopFailure
  })
}

document.onvisibilitychange = () => {
  if (!document.hidden) return
  playback.stop()
  if (recording === 'waiting') {
    cancelMic?.(true)
    stopFailure('Return to this tab to record.')
  } else if (recording === 'live') cancelMic?.()
}
$('retryTake').onclick = () => {
  error = ''
  if (clip.take.samples) transcribe(clip.take,clip.take.samples,false)
  else finish(clip.take.blob)
}
$('retryRef').onclick = () => {
  if (reference) transcribe(clip,reference,true)
  else choose(pack,pack.clips.indexOf(clip))
}
$('restore').onclick = () => {
  const old = clip.previous
  clip.previous = null
  remember(old)
  render()
}
$('reveal').onclick = $('show').onclick = () => { hideWords = !hideWords; render() }
$('source').onclick = () => details(pack,clip)
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => button.closest('dialog').close()

primeWorker()
catalog = await library(choose)
importer(catalog.hasFeed,playback.stop,collection => {
  const replaced = catalog.add(collection)
  if (replaced) for (const item of replaced.clips) spoken.delete(item)
  choose(collection,collection.selected)
  window.scrollTo(0,0)
})
await choose(catalog.initial,0)
