let model, loaded
async function transcribe({id, audio, language}) {
  const progress = message => postMessage({id, progress:message})
  try {
    const checkpoint = language === 'sv'
      ? 'onnx-community/kb-whisper-tiny-ONNX' : 'Xenova/whisper-tiny'
    if (model && loaded !== checkpoint) {
      await model.dispose()
      model = null
    }
    if (!model) {
      progress('Loading speech model…')
      const local = new URL('./engine/',self.location.href).href
      const runtime = await import(local + 'transformers.min.js').catch(() => null)
      const {env,pipeline} = runtime ?? await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js')
      if (runtime) {
        env.remoteHost = local
        env.backends.onnx.wasm.wasmPaths = local
      }
      env.allowLocalModels = false
      env.backends.onnx.wasm.numThreads = 1
      model = await pipeline('automatic-speech-recognition', checkpoint, {
        device:'wasm', dtype:'q8',
        progress_callback: e => {
          if (e.status === 'progress' && e.total > 1000000)
            progress('Loading speech model · ' + Math.round(e.progress) + '% of file')
        }
      })
      loaded = checkpoint
    }
    progress('Transcribing on this device…')
    const result = await model(audio, {language, task:'transcribe', chunk_length_s:25, stride_length_s:3, max_new_tokens:96})
    const text = result.text.trim()
    if (!text) throw new Error('No words detected.')
    postMessage({id,text})
  } catch (e) {
    const detail = String(e.message || e)
    const network = /fetch|network|dynamically imported/i.test(detail)
    const error = !model && network
      ? 'Speech download failed. Check your connection and retry. Your audio is still here.'
      : (model ? 'Transcription failed. ' : 'Speech model unavailable. ') + detail.slice(0,150)
    postMessage({id,error})
  }
}
let queue = Promise.resolve()
self.onmessage = event => { queue = queue.then(() => transcribe(event.data)) }
