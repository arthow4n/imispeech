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
let neighborTimer, playing, listened, differences, playbackError = ''
let autoStop = true
let engine, engineError = ''
const spoken = new Map()
const playback = createPlayer(() => {
  clearTimeout(neighborTimer)
  catalog.listened()
  prepare(pack.locale).catch(()=>{})
},message => {
  playbackError = message
  render()
  bringIntoView('errors')
},(mode,complete) => {
  const finished = playing && !mode
  playing = mode
  listened = complete
  if (finished && complete && reference) anticipate()
  if (mode === 'reference' && clip?.take) clip.take.reviewed = true
  if (mode && playbackError) {
    playbackError = ''
    render()
  } else guide()
  if (mode === 'listen' || mode === 'reference') bringIntoView($('expected').hidden ? 'show' : 'expected')
  if (mode === 'mine') bringIntoView('heard')
})

// Only scroll the text pane when a new status or result would be hidden.
// Leave the reference in view whenever possible, even at large text sizes.
function bringIntoView(id) {
  const target = $(id)
  if (!target.getClientRects().length) return
  const section = target.closest('section')
  const pane = getComputedStyle(section).overflowY === 'auto' ? section : $('transcripts')
  if (pane.scrollHeight <= pane.clientHeight) return
  const box = target.getBoundingClientRect()
  const view = pane.getBoundingClientRect()
  if (box.top < view.top || box.height > view.height-12) pane.scrollTop += box.top-view.top-6
  else if (box.bottom > view.bottom-6) pane.scrollTop += box.bottom-view.bottom+6
}

// Keep each physical target dedicated to one job. Playback finishing can
// suggest recording, but can never turn a second tap on Listen into mic access.
function guide() {
  const take = clip?.take
  let next = 'listen'
  if (recording) next = 'record'
  else if (playing) next = playing === 'listen' || playing === 'paused' ? 'listen' : ''
  else if (clip?.error || take?.error) next = ''
  else if (playbackError) next = 'listen'
  else if (take?.inFlight) next = 'mine'
  else if (differences && !take?.reviewed) next = 'pair'
  else if ((listened || take || error) && !$('record').disabled) next = 'record'
  for (const id of ['listen','record','mine','pair']) $(id).classList.toggle('primary',id === next)
  const clips = pack?.clips.length
  const imported = pack?.imported && !listened && !playing
  $('cue').textContent = playing === 'paused' ? 'Paused' : playing ? 'Listen to the line'
    : listened ? 'Your turn' : imported ? (clips === 1 ? 'Clip ready' : clips + ' clips ready') : 'Listen, then repeat'
  const loadingFeedback = engine && engine.locale === pack.locale && !engine.ready
  $('guide').textContent = playing === 'paused' ? 'Resume the clip or record when ready.'
    : listened && !playing && loadingFeedback ? 'You can record while feedback loads.'
    : listened && !playing ? 'Tap Record, say the line and pause.'
    : imported && clips > 1 ? 'Listen here or choose another line in Clips.'
    : 'Tap Record and say the line. Pause to finish.'
}

function privacy() {
  const mb = forLanguage(new Intl.Locale(pack.locale).language).downloadMB
  const ready = engine?.ready && engine.locale === pack.locale
  $('privacyIcon').setAttribute('href',ready && clip.take ? '#info' : '#lock')
  $('privacyText').textContent = ready
    ? clip.take ? 'Recognition can mishear either voice.' : 'Your recording stays on this device.'
    : 'Audio stays here. First use loads about '+mb+' MB.'
  $('retryEngine').hidden = !!recording || !engineError || !!clip.take?.error || !!clip.error
}

function prepare(locale) {
  if (engine?.locale === locale) return engine.job
  const token = engine = {locale,ready:false}
  engineError = ''
  $('engine').hidden = false
  $('engine').classList.remove('error')
  $('engine').removeAttribute('role')
  $('engine').textContent = 'Getting feedback ready…'
  privacy()
  guide()
  const meter = $('engineProgress')
  meter.removeAttribute('value')
  meter.hidden = false
  token.job = warmup(locale,(message,fraction) => {
    if (engine !== token) return
    $('engine').textContent = fraction === undefined ? message :
      'Loading speech files · '+Math.round(100*fraction)+'%'
    if (fraction === undefined) meter.removeAttribute('value')
    else meter.value = fraction
  }).then(() => {
    if (engine !== token) return
    token.ready = true
    meter.hidden = true
    $('engine').textContent = ''
    $('engine').hidden = false
    privacy()
    guide()
  }).catch(e => {
    if (engine === token) {
      meter.hidden = true
      engine = null
      engineError = e.message
      $('engine').setAttribute('role','alert')
      $('engine').textContent = engineError
      $('engine').classList.add('error')
      privacy()
      guide()
      if (!recording) bringIntoView('retryEngine')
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
  for (const id of ['browse','add','following','previous','source','restore','retryTake','retryRef'])
    $(id).disabled = busy
  $('library').inert = busy
  $('record').disabled = !ready || Boolean(microphoneProblem()) || recording === 'saving'
  $('record').classList.toggle('listening',recording === 'live')
  $('level').hidden = $('elapsed').hidden = recording !== 'live'
  $('studio').dataset.recording = recording
  $('review').hidden = !clip.take || busy
  guide()
  $('record').querySelector('use').setAttribute('href',recording === 'live' ? '#stop' : '#mic')
  $('recordLabel').textContent = ({
    waiting:'Cancel',live:'Stop',saving:'Saving…'
  })[recording] || (clip.take ? 'Try again' : 'Record')
  $('record').setAttribute('aria-label',({
    waiting:'Cancel microphone request',live:'Stop recording',saving:'Saving recording'
  })[recording] || (clip.take ? 'Try again with a new recording' : 'Record my take'))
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
  differences = !!(result?.groups.length && take?.text)
  controls()
  privacy()
  const previous = shown && shown !== take
  const refProblem = clip.error && clip.error === take?.error ? 'Reference text unavailable.' : clip.error
  const expected = clip.text || refProblem || clip.progress || 'Preparing the reference…'
  $('expected').className = !clip.text ? (clip.error ? 'error' : 'pending') : expected.length > 76 ? 'long' : ''
  marked('expected',expected,result?.reference)
  $('expected').hidden = hideWords && Boolean(clip.text) && !shown
  $('show').hidden = !$('expected').hidden
  $('reveal').setAttribute('aria-pressed',$('expected').hidden)
  $('reveal').setAttribute('aria-label',$('expected').hidden ? 'Show words' : 'Hide words')
  $('reveal').querySelector('use').setAttribute('href',$('expected').hidden ? '#hide' : '#eye')
  $('reveal').hidden = !clip.text || !!shown
  $('retryRef').hidden = !clip.error || !!(reference && take?.error)
  $('retryRef').textContent = !reference ? 'Retry audio' : 'Retry transcription'
  $('refStatus').textContent = provenance(pack,clip)
  $('refLength').textContent = length(clip)
  $('result').hidden = !shown && !take
  $('voiceTitle').textContent = previous || (recording && shown) ? 'Last result' : 'Your take'
  $('mine').hidden = !take
  $('pair').hidden = !take?.samples || !!recording
  $('takeLength').textContent = take?.samples && !previous ? (take.samples.length/rate).toFixed(1)+' s' : ''
  $('heard').hidden = !shown?.text
  marked('heard',shown?.text || '',result?.take)
  $('observation').hidden = !result
  $('observation').textContent = result?.summary || ''
  const time = !previous && !take?.inFlight && (!result || result.groups.length === 0 || take?.stats?.clipped)
    ? timing(referenceStats,take?.stats) : ''
  $('timing').hidden = !time
  $('timing').textContent = time
  $('retryTake').hidden = !!recording || !take?.error
  $('restore').hidden = !!recording || !previous || !take?.error
  $('prompt').hidden = !reference || !!take || !!recording || !!error || !!playbackError || !!microphoneProblem() || !!clip.error
  $('activity').textContent = (!reference && !clip.error && clip.text ? 'Loading audio…' : '') || ({
    waiting:'Allow the microphone to start recording.',
    live:autoStop ? 'Speak now. Pause or tap Stop.' : 'Speak now, then tap Stop.',
    saving:'Preparing replay…'
  })[recording] || take?.progress || ''
  $('activityRow').hidden = !$('activity').textContent
  $('errors').textContent = playbackError || error || microphoneProblem() || (!recording && take?.error) || ''
  $('engine').hidden = !!engineError && (clip.error === engineError || take?.error === engineError)
  $('studio').classList.toggle('has-result', !!shown?.text)
  $('studio').classList.toggle('processing',!!take?.inFlight || recording === 'saving')
}

// For untimed material, prepare the next two labels while the learner is
// reading. Only one neighboring clip may run at a time. Stop scheduling when
// a take starts, the user leaves the page or the selection changes.
function anticipate() {
  clearTimeout(neighborTimer)
  if (!pack.imported || !pack.samples || !clip.text || !engine?.ready || engine.locale !== pack.locale || recording || playing ||
      document.hidden || clip.take?.inFlight || $('importer').open) return
  const position = pack.clips.indexOf(clip)
  const neighbor = pack.clips.slice(position+1,position+3)
    .find(item => !item.text && !item.error && !item.inFlight)
  if (!neighbor) return
  const job = loading
  neighborTimer = setTimeout(() => {
    if (job !== loading || playing || recording || document.hidden || clip.take?.inFlight || $('importer').open) return
    transcribe(neighbor,portion(pack.samples,rate,neighbor),true,true)
  },3500)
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
    ? 'Transcribing this take…' : 'You can replay while feedback loads.'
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
      $('engine').setAttribute('role','alert')
      $('engine').textContent = engineError
      $('engine').classList.add('error')
    }
  } finally {
    target.inFlight = false
    target.progress = ''
    refresh()
    if (clip === session && !recording && (isReference || target === session.take)) {
      if (target.error) bringIntoView(isReference ? 'retryRef' : 'retryTake')
      else if (session.take?.text) bringIntoView('result')
    }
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
  error = playbackError = ''
  reference = referenceStats = null
  $('transcripts').scrollTop = 0
  for (const section of $('transcripts').children) section.scrollTop = 0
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
  if (error) bringIntoView('errors')
}

// An interrupted download can leave both sides without words. One retry
// reuses both local recordings and shares the same model preparation.
function transcribeTake(take) {
  if (reference && !clip.text) transcribe(clip,reference,true)
  transcribe(take,take.samples,false)
  bringIntoView('activityRow')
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
  transcribeTake(take)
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
  error = playbackError = ''
  recording = 'waiting'
  $('elapsed').textContent = '0.0 s'
  meter.forEach(bar => bar.style.removeProperty('--amplitude'))
  render()
  bringIntoView('activityRow')
  const levels = []
  cancelMic = capture(reference.length/rate,{
    begin(auto) {
      recording = 'live'
      autoStop = auto
      render()
      bringIntoView('activityRow')
      catalog.listened()
      prepare(pack.locale).catch(()=>{})
    },
    tick(elapsed,rms) {
      $('elapsed').textContent = elapsed.toFixed(1)+' s'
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
  if (clip.take.samples) transcribeTake(clip.take)
  else finish(clip.take.blob)
}
$('retryRef').onclick = () => {
  if (reference) transcribe(clip,reference,true)
  else choose(pack,pack.clips.indexOf(clip))
}
$('restore').onclick = () => {
  playback.stop()
  const old = clip.previous
  clip.previous = null
  remember(old)
  render()
}
$('reveal').onclick = $('show').onclick = () => { hideWords = !hideWords; render() }
$('source').onclick = () => details(pack,clip)
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => button.closest('dialog').close()
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.onclick = event => {
    if (event.target !== dialog) return
    const box = dialog.getBoundingClientRect()
    if (event.clientY < box.top || event.clientY > box.bottom ||
        event.clientX < box.left || event.clientX > box.right) dialog.close()
  }
}

primeWorker()
catalog = await library(choose,playback.stop)
importer(catalog.hasFeed,playback.stop,collection => {
  const replaced = catalog.add(collection)
  if (replaced) for (const item of replaced.clips) spoken.delete(item)
  choose(collection,collection.selected)
  window.scrollTo(0,0)
})
await choose(catalog.initial,0)
