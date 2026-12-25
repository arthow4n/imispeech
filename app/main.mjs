import { compare } from './compare.mjs'
import { recognize } from './speech.mjs'
import { episodes, route, cues } from './podcast.mjs'

const $ = selector => document.querySelector(selector)
const record = $('#record'), mic = $('#mic')
const heard = $('#heard'), status = $('#status'), locale = $('#locale')
const reference = $('#reference'), take = $('#take')
const canRecord = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder)
if (!canRecord) mic.textContent = 'Recording unavailable. Try HTTPS or localhost in a supported browser.'
function language() {
  return Intl.getCanonicalLocales(locale.value.trim())[0]
}

function render() {
  $('table').hidden = true
  $('#diff').textContent = ''
  const hint = $('#hint')
  let rows
  try {
    rows = compare($('#expected').textContent, heard.textContent, language())
  } catch (error) {
    hint.textContent = error.message.startsWith('Use up') ? error.message : 'Enter a valid language tag such as sv-SE.'
    return
  }
  hint.textContent = rows.length ? '' : 'Words appear here when both transcripts are ready.'
  const differences = rows.filter(row => row[2] !== 'Same')
  if (rows.length) $('#diff').textContent = differences.length
    ? 'Reference / take · ' + differences.map(([a,b]) => (a ?? '—') + ' / ' + (b ?? '—')).join(' · ')
    : 'Both transcripts contain the same words.'
  $('tbody').replaceChildren()
  for (const row of rows) {
    const tr = $('tbody').insertRow()
    if (row[2] === 'Same') tr.className = 'same'
    for (const value of row) tr.insertCell().textContent = value ?? '—'
  }
  $('table').hidden = !rows.length
}

render()

function attach(player, blob) {
  URL.revokeObjectURL(player.src)
  player.src = URL.createObjectURL(blob)
  player.hidden = false
}
reference.onerror = () => {
  $('#hint').textContent = 'Cannot play this reference. Choose another audio format.'
}
take.onerror = () => { mic.textContent = 'This recording could not be played.' }

function controls(mode) {
  $("#clips").inert = $("#file").disabled = $("#download").disabled = Boolean(mode)
  const busy = Boolean(mode)
  $('#episodes').inert = $('#authentic').disabled = $('#starter').disabled = busy
  if (busy) {
    reference.pause()
    take.pause()
  }
  reference.controls = take.controls = !busy
  record.disabled = !canRecord || !selected || (busy && mode !== 'record')
  locale.disabled = busy
  record.textContent = mode === 'record' ? 'Stop recording' : recording ? 'Try again' : 'Record locally'
  record.classList.toggle('active', mode === 'record')
}

let selected, recording, recorder
controls()
function stopRecording() {
  if (recorder?.state === 'recording') {
    controls('saving')
    recorder.stop()
    recorder.stream.getTracks().forEach(track => track.stop())
  }
}
record.onclick = async () => {
  if (recorder) return stopRecording()
  controls('waiting')
  mic.textContent = 'Waiting for microphone access…'
  let stream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    if (document.hidden) throw new Error('Tab hidden')
    recorder = new MediaRecorder(stream)
    const chunks = []
    let failed = false
    recorder.ondataavailable = event => {
      if (event.data.size) chunks.push(event.data)
    }
    recorder.onerror = () => { failed = true }
    recorder.onstop = () => {
      clearTimeout(limit)
      stream.getTracks().forEach(track => track.stop())
      if (chunks.length && !failed) {
        recording = {blob:new Blob(chunks, { type: chunks[0].type || recorder.mimeType })}
        attach(take, recording.blob)
        transcribe(recording)
        mic.textContent = 'Replay your take or record again to replace it.'
      } else {
        mic.textContent = 'No new audio captured. Try again.'
      }
      recorder = null
      controls()
    }
    recorder.start()
    const limit = setTimeout(stopRecording, 60000)
    controls('record')
    mic.textContent = 'Recording locally • stops after 60 seconds'
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop())
    recorder = null
    controls()
    mic.textContent = error.name === 'NotAllowedError'
      ? 'Microphone access blocked. Allow this site to use the microphone and try again.'
      : 'Could not record. Check your microphone and try again.'
  }
}

document.onvisibilitychange = () => {
  if (document.hidden) stopRecording()
}

import { segment, wav, pauseBounded } from './clips.mjs'
const progress = $('#progress'), list = $('#clips'), expected = $('#expected')
async function transcribe(item) {
  const ref = item === selected
  const output = ref ? expected : heard
  const label = ref ? $('#refStatus') : status
  const retry = ref ? $('#retryRef') : $('#retryTake')
  const tag = locale.value.trim()
  const current = () => (ref ? selected : recording) === item && tag === locale.value.trim()
  retry.hidden = true
  if (ref) output.textContent = ''
  render()
  const previous = !ref && output.textContent ? 'Previous result shown. ' : ''
  label.textContent = previous + 'Preparing audio…'
  try {
    if (!item.text || (item.tag && item.tag !== tag)) {
      const text = await recognize(item.blob, tag, message => {
        if (current()) label.textContent = previous + message
      })
      if (!current()) return
      item.text = text
      item.tag = tag
      item.source = 'Machine transcript'
    }
    label.textContent = item.source
    if (ref) {
      const synthetic = item.source.startsWith('Synthetic')
      item.badge.textContent = item.tag ? 'Automatic' : synthetic ? 'Sample' : item.credit || 'Publisher'
    }
    output.textContent = item.text
    render()
  } catch (error) {
    if (!current()) return
    label.textContent = previous + error.message
    retry.hidden = false
    retry.onclick = () => transcribe(item)
  }
}
locale.onchange = () => {
  if (selected) transcribe(selected)
  if (recording) transcribe(recording)
}

function timestamp(seconds) {
  const tenths = Math.round(seconds * 10)
  return Math.floor(tenths/600) + ':' + (tenths % 600 / 10).toFixed(1).padStart(4,'0')
}

function showClips(samples, rate, clips) {
  list.replaceChildren()
  $('#practice').hidden = false
  $('#picker').open = false
  $('#picker').hidden = clips.length < 2
  for (const clip of clips) clip.short = !!samples && pauseBounded(samples,rate,clip)
  clips.sort((a,b) => Number(b.short) - Number(a.short))
  function choose(clip) {
    if (selected === clip) return
    selected?.button.setAttribute('aria-pressed', 'false')
    selected = clip
    clip.button.setAttribute('aria-pressed', 'true')
    $('#selected').textContent = 'Reference · ' + timestamp(clip.start) + ' – ' + timestamp(clip.end)
    take.pause()
    URL.revokeObjectURL(take.src)
    take.removeAttribute('src')
    take.load()
    take.hidden = true
    if (canRecord) mic.textContent = ''
    recording = null
    heard.textContent = status.textContent = ''
    $('#retryTake').hidden = true
    if (!clip.url) clip.blob ??= wav(samples, rate, clip)
    if (clip.url) {
      URL.revokeObjectURL(reference.src)
      reference.src = clip.url
      reference.hidden = false
    } else attach(reference, clip.blob)
    transcribe(clip)
  }
  for (const clip of clips) {
    const button = clip.button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('aria-pressed', 'false')
    button.textContent = !samples ? clip.text : '▶  ' + timestamp(clip.start) + ' – ' + timestamp(clip.end)
    clip.badge = document.createElement('span')
    clip.badge.textContent = clip.text ? 'Script' : clip.short ? 'Short pause cut' : 'Listen'
    button.append(clip.badge)
    button.onclick = () => {
      choose(clip)
      $('#picker').open = false
      reference.currentTime = 0
      reference.play().catch(() => { progress.textContent = 'Press play in the clip player.' })
    }
    list.append(button)
  }
  list.scrollTop = 0
  choose(clips[0])
  $('#practice').scrollIntoView()
}

async function importEpisode(file, episode) {
  controls('loading')
  const publisher = $('#publisher')
  publisher.hidden = true
  try {
    let captions = ''
    if (!file) {
      progress.textContent = 'Downloading episode…'
      const options = { credentials:'same-origin', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(90000) }
      const response = await fetch(episode.audio, options)
      if (!response.ok) throw new Error()
      file = await response.blob()
      if (episode.captions?.startsWith('https://')) {
        try {
          const track = await fetch(episode.captions, {...options,signal:AbortSignal.timeout(5000)})
          if (track.ok) captions = await track.text()
        } catch { /* Fall back to local transcription. */ }
      }
    }
    progress.textContent = 'Reading audio…'
    const context = new OfflineAudioContext(1, 1, 16000)
    const decoded = await context.decodeAudioData(await file.arrayBuffer())
    progress.textContent = 'Finding pauses…'
    await new Promise(resolve => setTimeout(resolve, 30))
    const samples = decoded.getChannelData(0)
    const timed = cues(captions,decoded.duration)
    const clips = timed.length ? timed : segment(samples, decoded.sampleRate)
    if (!clips.length) {
      progress.textContent = 'No sound found. Choose another file.'
      return
    }
    showClips(samples, decoded.sampleRate, clips)
    progress.textContent = clips.length + (clips.length === 1 ? ' clip' : ' clips') +
      ' ready'
    return true
  } catch {
    progress.textContent = file ? 'Cannot read this audio. Try a shorter MP3 or WAV file.' :
      'The host could not provide audio here. Choose a downloaded file instead.'
    if (!file) {
      $('#fallback').open = true
      if (/^https:\/\/www\.sverigesradio\.se\/avsnitt\//.test(episode.link)) {
        publisher.href = episode.link
        publisher.hidden = false
        progress.textContent = 'This episode could not be imported here. Listen on Sveriges Radio, choose a local file or try a Swedish sample.'
        results.replaceChildren()
      }
      progress.scrollIntoView({block:'center'})
    }
  } finally {
    controls()
  }
}
$('#file').onchange = event => {
  const file = event.target.files[0]
  if (file) importEpisode(file)
  event.target.value = ''
}
$('#authentic').onclick = () => {
  locale.value = 'sv-SE'
  results.replaceChildren()
  $('#publisher').hidden = true
  progress.textContent = ''
  showClips(null,16000,[{
    text:'USA:s president George W. Bush välkomnade beskedet.',
    url:'swedish.wav', start:0, end:5.76,
    source:'Swedish speech · Google FLEURS transcript', credit:'FLEURS'
  }])
  controls()
  reference.play().catch(() => { $('#refStatus').textContent = 'Google FLEURS · Press play to listen.' })
}
$('#starter').onclick = async () => {
  controls('loading')
  $('#publisher').hidden = true
  try {
    const {samples} = await import('./samples.mjs')
    locale.value = 'sv-SE'
    const clips = await Promise.all(samples.map(async ([text,base64]) => {
      const blob = new Blob([Uint8Array.from(atob(base64),c => c.charCodeAt(0))],{type:'audio/mpeg'})
      const decoded = await new OfflineAudioContext(1,1,16000).decodeAudioData(await blob.arrayBuffer())
      return {text,blob,start:0,end:decoded.duration,source:'Synthetic Swedish · Original script'}
    }))
    results.replaceChildren()
    showClips(null,16000,clips)
    progress.textContent = 'Synthetic Swedish samples'
  } catch {
    progress.textContent = 'Could not open the sample. Try again.'
  } finally {
    controls()
  }
}
const results = $('#episodes')
$('#example').onclick = event => {
  event.preventDefault()
  if ($('#download').disabled) return
  $('#url').value = event.currentTarget.href
  $('#download').click()
}
$('#download').onclick = async () => {
  results.replaceChildren()
  $('#publisher').hidden = true
  controls('loading')
  try {
    const source = route($('#url').value.trim() || 'https://www.sverigesradio.se/poddar/meny', location.origin)
    if (source.audio) return await importEpisode(null,source)
    progress.textContent = 'Finding episodes…'
    let response = await fetch(source.rss || '/meny',{signal:AbortSignal.timeout(20000),referrerPolicy:'no-referrer'})
    if (!source.rss && response.status === 404) response = await fetch(source.feed,{credentials:'omit'})
    if (!response.ok) throw new Error()
    const saved = response.headers.get('X-Feed-Source') === 'saved'
    const items = episodes(await response.text(),response.url,location.origin)
    if (!items.length) {
      progress.textContent = 'No playable episodes found. Try again later.'
      return
    }
    if (source.rss && new URL(source.rss).origin === location.origin &&
        new URL(source.rss).pathname === '/practice.rss') locale.value = 'sv-SE'
    const match = source.path && items.find(item => item.link?.split('?')[0].endsWith(source.path))
    if (match) return await importEpisode(null,match)
    progress.textContent = (saved ? 'Showing a saved list. Newer episodes may be missing. ' : '') +
      (source.path ? 'Episode not found. Choose another.' : 'Choose an episode. Some hosts block audio import.')
    for (const item of items) {
      const button = document.createElement('button')
      button.type = 'button'
      const date = new Date(item.date)
      button.textContent = (isNaN(date) ? '' : date.toLocaleDateString() + ' · ') + item.title
      button.onclick = async () => {
        if (await importEpisode(null,item)) {
          results.replaceChildren()
          $('#practice').scrollIntoView()
        }
      }
      results.append(button)
    }
  } catch (error) {
    progress.textContent = error.message.startsWith('Use ') ? error.message :
      'Cannot open that link. Check the podcast address or choose an audio file.'
  } finally {
    controls()
  }
}
$('form').onsubmit = event => {
  event.preventDefault()
  if (!$('#download').disabled) $('#download').click()
}
