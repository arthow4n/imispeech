// One live utterance. This adapter has no access to recorded blobs.
const Engine = window.SpeechRecognition ?? window.webkitSpeechRecognition
export const available = Boolean(Engine)

export function listen(locale, finish) {
  const engine = new Engine()
  engine.lang = locale
  let done = false
  function complete(text) {
    if (done) return
    done = true
    clearTimeout(timeout)
    finish(text)
  }
  function cancel() {
    complete('')
    engine.abort()
  }
  const timeout = setTimeout(cancel, 30000)
  engine.onresult = event => complete(event.results[0][0].transcript)
  engine.onerror = engine.onend = () => complete('')
  try {
    engine.start()
  } catch {
    complete('')
  }
  return cancel
}
