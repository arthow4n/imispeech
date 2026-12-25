import { compare } from './compare.mjs'
import { available, listen } from './speech.mjs'

const $ = selector => document.querySelector(selector)
const record = $('#record'), live = $('#live'), mic = $('#mic')
const heard = $('#heard'), status = $('#status'), locale = $('#locale')
const reference = $('#reference'), take = $('#take')
const canRecord = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder)
if (!canRecord) mic.textContent = 'Recording unavailable. Try HTTPS or localhost in a supported browser.'
if (!available) $('#notice').textContent = 'Live recognition unavailable here. Enter a transcript below.'

function language() {
  return Intl.getCanonicalLocales(locale.value.trim())[0]
}

function render() {
  $('table').hidden = true
  const hint = $('#hint')
  let rows
  try {
    rows = compare($('#expected').value, heard.value, language())
  } catch (error) {
    hint.textContent = error.message.startsWith('Use up') ? error.message : 'Enter a valid language tag such as sv-SE.'
    return
  }
  hint.textContent = rows.length ? '' : 'Enter expected words and a transcript to compare.'
  $('tbody').replaceChildren()
  for (const row of rows) {
    const tr = $('tbody').insertRow()
    if (row[2] === 'Same') tr.className = 'same'
    for (const value of row) tr.insertCell().textContent = value ?? '—'
  }
  $('table').hidden = !rows.length
}

function manual() {
  $('#source').textContent = 'Manual transcript'
  status.textContent = ''
  render()
}
heard.oninput = manual
$('#expected').oninput = locale.oninput = render
render()

function attach(player, blob) {
  URL.revokeObjectURL(player.src)
  player.src = URL.createObjectURL(blob)
  player.hidden = false
}
$('#file').onchange = event => {
  const file = event.target.files[0]
  if (file) attach(reference, file)
}
reference.onerror = () => {
  $('#hint').textContent = 'Cannot play this reference. Choose another audio format.'
}
take.onerror = () => { mic.textContent = 'This recording could not be played.' }

function controls(mode) {
  const busy = Boolean(mode)
  if (busy) {
    reference.pause()
    take.pause()
  }
  reference.controls = take.controls = !busy
  record.disabled = !canRecord || (busy && mode !== 'record')
  live.disabled = !available || (busy && mode !== 'live')
  locale.disabled = heard.disabled = mode === 'live'
  record.textContent = mode === 'record' ? 'Stop recording' : 'Record locally'
  record.classList.toggle('active', mode === 'record')
  live.textContent = mode === 'live' ? 'Cancel recognition' : 'Start live recognition'
}
controls()

let recorder, cancel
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
        attach(take, new Blob(chunks, { type: chunks[0].type || recorder.mimeType }))
        heard.value = ''
        manual()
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
  } catch {
    stream?.getTracks().forEach(track => track.stop())
    recorder = null
    controls()
    mic.textContent = 'Could not record. Check microphone permission and try again.'
  }
}

live.onclick = () => {
  if (cancel) return cancel()
  try {
    const tag = language()
    controls('live')
    status.textContent = 'Listening… A result will replace your transcript.'
    const abort = listen(tag, text => {
      cancel = null
      controls()
      if (text) {
        heard.value = text
        $('#source').textContent = 'Recognized live (' + tag + ')'
        status.textContent = 'This transcript is from a separate live attempt.'
        render()
      } else {
        status.textContent = 'No new transcript. Type what you heard or try again.'
      }
    })
    if (locale.disabled) cancel = abort
  } catch {
    controls()
    status.textContent = 'Check the locale or enter a transcript manually.'
  }
}
document.onvisibilitychange = () => {
  if (document.hidden) {
    stopRecording()
    cancel?.()
  }
}
