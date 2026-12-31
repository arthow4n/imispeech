import { endpoint } from './acoustics.mjs'
import { wav } from './clips.mjs'

export function microphoneProblem(error) {
  if (!window.isSecureContext) return 'Open this page over HTTPS to record.'
  if (document.permissionsPolicy?.allowsFeature('microphone') === false ||
      document.featurePolicy?.allowsFeature('microphone') === false)
    return 'This view blocks the microphone. Open the site in a browser tab.'
  if (!navigator.mediaDevices?.getUserMedia ||
      !(window.MediaRecorder || (window.AudioContext && window.AudioWorkletNode)))
    return 'This browser cannot record. Try a current browser.'
  if (!error) return ''
  if (['NotAllowedError','SecurityError'].includes(error.name))
    return 'Microphone blocked. Allow it in site settings, then try again.'
  if (error.name === 'NotFoundError') return 'No microphone found. Connect one and try again.'
  if (error.name === 'NotReadableError') return 'Microphone busy. Close other recording apps and try again.'
  return 'Recording stopped unexpectedly. Please try again.'
}

function mediaRecorder(stream, complete) {
  const recorder = new MediaRecorder(stream)
  const chunks = []
  let failed = false
  recorder.ondataavailable = event => {
    if (event.data.size) chunks.push(event.data)
  }
  recorder.onerror = () => { failed = true }
  recorder.onstop = () => complete(failed || !chunks.length ? null :
    new Blob(chunks, {type:chunks[0].type || recorder.mimeType}))
  recorder.start()
  return () => { if (recorder.state === 'recording') recorder.stop() }
}

function pcmRecorder(context, source, seconds, complete) {
  const recorder = new AudioWorkletNode(context,'mono-take',{
    numberOfOutputs:0, channelCount:1, channelCountMode:'explicit', processorOptions:{seconds}
  })
  const rate = context.sampleRate
  recorder.onprocessorerror = () => complete(null)
  recorder.port.onmessage = ({data}) => complete(data.length ?
    wav(data,rate,{start:0,end:data.length/rate}) : null)
  source.connect(recorder)
  return () => recorder.port.postMessage('stop')
}

// Both recorders use the same mic stream and the same single-take pipeline.
// A pending permission prompt can outlive Cancel. Close any late stream too.
export function capture(seconds, {begin, tick, finish, fail}) {
  const Context = window.AudioContext || window.webkitAudioContext
  let context, stream, timer, deadline, stopRecorder, closed = false
  let analyser, levels, source
  const done = endpoint(seconds)
  const limit = Math.max(12,Math.min(30,Math.ceil(seconds*2+6)))

  function release() {
    closed = true
    clearTimeout(deadline)
    clearInterval(timer)
    stream?.getTracks().forEach(track => track.stop())
    context?.close().catch(()=>{})
    context = null
  }
  function complete(blob) {
    if (closed) return
    release()
    if (blob) finish(blob)
    else fail('No new audio was captured. Try again.')
  }
  function stop(discard = false) {
    if (closed || deadline) return
    if (discard || !stopRecorder) return release()
    clearInterval(timer)
    deadline = setTimeout(() => complete(null),4000)
    try { stopRecorder() } catch { complete(null) }
    // Release the mic as soon as Stop is tapped, before encoding finishes.
    stream.getTracks().forEach(track => track.stop())
  }
  try {
    context = new Context()
    context.resume().catch(()=>{})
  } catch { /* MediaRecorder can still use a manual stop. */ }

  async function open() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio:true})
      if (closed) return release()
      if (!window.MediaRecorder) await context.audioWorklet.addModule(new URL('./pcm.mjs',import.meta.url))
      if (closed) return release()
      if (document.hidden) {
        release()
        fail('Return to this tab to record.')
        return
      }
      try {
        source = context.createMediaStreamSource(stream)
        analyser = context.createAnalyser()
        analyser.fftSize = 2048
        levels = new Float32Array(analyser.fftSize)
        source.connect(analyser)
      } catch { analyser = null }
      stopRecorder = window.MediaRecorder ? mediaRecorder(stream,complete) : pcmRecorder(context,source,limit,complete)
      stream.getAudioTracks()[0].onended = () => stop()
      const since = performance.now()
      timer = setInterval(() => {
        const elapsed = (performance.now()-since)/1000
        let rms = 0
        if (analyser && context?.state === 'running') {
          analyser.getFloatTimeDomainData(levels)
          for (const value of levels) rms += value * value
          rms = Math.sqrt(rms / levels.length)
        }
        tick(elapsed,rms)
        if (elapsed >= limit || done(elapsed,rms)) stop()
      },50)
      begin(Boolean(analyser))
    } catch (e) {
      if (!closed) fail(microphoneProblem(e))
      release()
    }
  }
  open()
  return stop
}
