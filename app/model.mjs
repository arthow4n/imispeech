import {localEngine} from './engine.mjs'
let model, loaded
const local = new URL('./engine/',self.location.href).href
const upstream = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/'

async function inference({id, audio, language, timestamps}) {
  const progress = message => postMessage({id, progress:message})
  try {
    const checkpoint = language === 'sv'
      ? 'onnx-community/kb-whisper-tiny-ONNX' : 'Xenova/whisper-tiny'
    if (model && loaded !== checkpoint) {
      await model.dispose()
      model = null
    }
    if (!model) {
      progress('Preparing speech recognition…')
      const {env,pipeline} = await import((localEngine ? local : upstream) + 'transformers.min.js')
      if (localEngine) {
        env.remoteHost = local
        env.backends.onnx.wasm.wasmPaths = local
      }
      env.allowLocalModels = false
      env.backends.onnx.wasm.numThreads = 1
      const files = new Map()
      let shown = 0
      model = await pipeline('automatic-speech-recognition', checkpoint, {
        device:'wasm', dtype:'q8',
        progress_callback: e => {
          if (e.status !== 'progress' || !e.loaded) return
          files.set(e.file,e.loaded)
          const mb = Math.floor([...files.values()].reduce((a,b)=>a+b,0)/1e6)
          if (mb > shown) {
            shown = mb
            progress('Loading on-device speech · '+mb+' MB')
          }
        }
      })
      loaded = checkpoint
    }
    if (!audio) return postMessage({id,ready:true})
    progress('Listening back on this device…')
    const result = await model(audio, {language, task:'transcribe',
      return_timestamps:Boolean(timestamps), max_new_tokens:timestamps ? 200 : 96})
    const text = result.text.trim()
    if (!/[\p{L}\p{N}]/u.test(text)) throw new Error('No words')
    postMessage({id,text,chunks:result.chunks})
  } catch (e) {
    const detail = String(e.message || e)
    let error
    if (!model && /fetch|network|import|load|http|resolve|remote|404|502|offline/i.test(detail))
      error = 'The speech download failed. Check your connection and retry.'
    else if (!model) error = 'This browser could not start on-device speech recognition.'
    else if (/language/i.test(detail)) error = 'The recognizer does not support this language.'
    else if (detail === 'No words') error = 'No words were recognized. You can still replay the audio.'
    else error = 'This device could not transcribe the audio. Try again.'
    postMessage({id,error,reset:!model})
  }
}
let queue = Promise.resolve()
self.onmessage = event => { queue = queue.then(() => inference(event.data)) }
