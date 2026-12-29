import { endpoint } from './acoustics.mjs'

export function microphoneProblem(error) {
  if (!window.isSecureContext) return 'Open this page over HTTPS to record.'
  if (document.permissionsPolicy?.allowsFeature('microphone') === false ||
      document.featurePolicy?.allowsFeature('microphone') === false)
    return 'This view blocks the microphone. Open the site in a browser tab.'
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return 'This browser cannot record. Try a current browser.'
  if (!error) return ''
  if (['NotAllowedError','SecurityError'].includes(error.name))
    return 'Microphone blocked. Allow it in site settings, then try again.'
  if (error.name === 'NotFoundError') return 'No microphone found. Connect one and try again.'
  if (error.name === 'NotReadableError') return 'Microphone busy. Close other recording apps and try again.'
  return 'Recording stopped unexpectedly. Please try again.'
}

// The analyser reads levels from the same stream as the recorder. Without
// Web Audio we still support a manual stop, plus the absolute time limit.
export function capture(seconds, {begin, tick, finish, fail}) {
  const Context = window.AudioContext || window.webkitAudioContext
  let context, stream, recorder, timer, cancelled = false, failed = false
  let analyser, levels
  const chunks = []
  const done = endpoint(seconds)
  const limit = Math.max(12,Math.min(30,Math.ceil(seconds*2+6)))

  function release() {
    clearInterval(timer)
    stream?.getTracks().forEach(track => track.stop())
    context?.close().catch(()=>{})
    context = null
  }
  function stop(discard = false) {
    cancelled ||= discard
    if (recorder?.state === 'recording') recorder.stop()
    else cancelled = true
    release()
  }
  try {
    context = new Context()
    context.resume().catch(()=>{})
  } catch { /* A manual stop still works. */ }

  async function open() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio:true})
      if (cancelled || document.hidden) {
        release()
        if (!cancelled) fail('Return to this tab to record.')
        return
      }
      recorder = new MediaRecorder(stream)
      try {
        analyser = context.createAnalyser()
        analyser.fftSize = 2048
        levels = new Float32Array(analyser.fftSize)
        context.createMediaStreamSource(stream).connect(analyser)
      } catch { analyser = null }
      recorder.ondataavailable = event => {
        if (event.data.size) chunks.push(event.data)
      }
      recorder.onerror = () => { failed = true }
      recorder.onstop = () => {
        release()
        if (cancelled) return
        if (failed || !chunks.length) return fail('No new audio was captured. Try again.')
        finish(new Blob(chunks, {type:chunks[0].type || recorder.mimeType}))
      }
      stream.getAudioTracks()[0].onended = () => {
        if (recorder.state === 'recording') stop()
      }
      recorder.start()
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
      release()
      if (!cancelled) fail(microphoneProblem(e))
    }
  }
  open()
  return stop
}
