import { measure } from './acoustics.mjs'
import { portion } from './clips.mjs'
import { feedback, timing } from './feedback.mjs'
import { warmup, recognize } from './speech.mjs'
import { capture, microphoneProblem } from './capture.mjs'
import { decode, loadClip, rate } from './import.mjs'
import { createPlayer } from './player.mjs'
import { library, length } from './library.mjs'
import { importer } from './add.mjs'
import { provenance, details } from './credits.mjs'

const $ = id => document.getElementById(id)
let catalog, pack, clip, reference, referenceStats, loading
let cancelMic, recording = '', error = '', hideWords = false
let engine, engineError = ''
const spoken = new Map()
const playback = createPlayer(() => {
  catalog.listened()
  prepare(pack.locale).catch(()=>{})
},message => { error = message; render() })

function privacy() {
  const mb = pack.locale.toLowerCase().split('-')[0] === 'sv' ? 150 : 65
  const ready = engine?.ready && engine.locale === pack.locale
  $('privacyText').textContent = ready
    ? 'Your recordings stay here. Recognition can mishear either voice.'
    : 'First listen loads about '+mb+' MB. Your recordings stay on this device.'
  $('retryEngine').hidden = !engineError || !!clip.take?.error || !!clip.error
}

function prepare(locale) {
  if (engine?.locale === locale) return engine.job
  const token = engine = {locale,ready:false}
  engineError = ''
  $('engine').textContent = 'Preparing on-device speech…'
  privacy()
  token.job = warmup(locale,progress => {
    if (engine === token) $('engine').textContent = progress
  }).then(() => {
    if (engine !== token) return
    token.ready = true
    $('engine').textContent = ''
    privacy()
  }).catch(e => {
    if (engine === token) {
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
  $('voiceTitle').textContent = previous ? 'Previous transcript' : 'Your take'
  $('mine').hidden = !take
  $('pair').hidden = !take?.samples || !!recording
  $('takeLength').textContent = take?.samples && !previous ? (take.samples.length/rate).toFixed(1)+' s' : ''
  $('heard').hidden = !shown?.text
  marked('heard',shown?.text || '',result?.take)
  $('observation').hidden = !result || previous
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

async function transcribe(target, samples, isReference) {
  if (target.inFlight) return
  const session = clip
  const locale = pack.locale
  const refresh = () => {
    if (clip === session && (isReference || target === session.take)) render()
  }
  target.inFlight = true
  target.error = ''
  target.progress = isReference ? 'Finding the words…' : 'Transcribing this take…'
  refresh()
  try {
    await prepare(locale)
    if (target !== session && target !== session.take) return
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
  } finally {
    target.inFlight = false
    target.progress = ''
    refresh()
  }
}

async function choose(collection,index,play = false) {
  if (recording) return
  const selected = collection.clips[index]
  if (selected === clip && reference) {
    if (play) playback.playReference()
    return
  }
  loading?.abort()
  const job = loading = new AbortController()
  pack = collection
  clip = selected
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
    if (play) playback.playReference()
  } catch {
    if (loading !== job) return
    clip.error = 'Could not load this recording. Check your connection and retry.'
    error = clip.error
    render()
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

catalog = await library(choose)
importer(catalog.hasFeed,playback.stop,collection => {
  for (const old of spoken.keys()) if (pack.imported && pack.clips.includes(old)) spoken.delete(old)
  catalog.add(collection)
  choose(collection,collection.selected)
  window.scrollTo(0,0)
})
await choose(catalog.initial,0)
