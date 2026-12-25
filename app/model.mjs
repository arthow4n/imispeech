let model
async function transcribe({id, audio, language}) {
  const progress = message => postMessage({id, progress:message})
  try {
    if (!model) {
      progress('Loading speech model…')
      const {env,pipeline} = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js')
      env.allowLocalModels = false
      env.backends.onnx.wasm.numThreads = 1
      model = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny', {
        device:'wasm', dtype:'q8',
        progress_callback: e => {
          if (e.status === 'progress' && e.total > 1000000)
            progress('Loading speech model · ' + Math.round(e.progress) + '% of file')
        }
      })
    }
    progress('Transcribing on this device…')
    const result = await model(audio, {language, task:'transcribe', chunk_length_s:25, stride_length_s:3, max_new_tokens:96})
    const text = result.text.trim()
    if (!text) throw new Error('No words detected.')
    postMessage({id,text})
  } catch (e) {
    postMessage({id, error:(model ? 'Transcription failed. ' : 'Speech model unavailable. ') + e.message.slice(0,150)})
  }
}
let queue = Promise.resolve()
self.onmessage = event => { queue = queue.then(() => transcribe(event.data)) }
