import {localEngine} from './engine.mjs'
import {forLanguage} from './checkpoint.mjs'
let model, loaded
const local = new URL('./engine/',self.location.href).href
const upstream = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/'
const wasmBytes = 21596019
const wasmIntegrity = 'sha256-xGZV6KlK/EUzjUyyuEBHX4jlAS1SRQmRblBQecAL+jk='

// Transformers caches model files, but a phone browser can drop the larger
// runtime from its HTTP cache between visits. Store only this fixed public
// dependency alongside the weights. Recording and import data never enter it.
async function runtimeBytes() {
  if (!localEngine) return
  const url = local+'ort-wasm-simd-threaded.jsep.wasm'
  let cache
  try { cache = await self.caches.open('imispeech-wasm-3.8.1') } catch { return }
  const hit = await cache.match(url).catch(()=>null)
  if (hit) {
    try {
      const data = await hit.arrayBuffer()
      if (data.byteLength === wasmBytes) return data
    } catch { /* Fetch a clean copy below. */ }
    await cache.delete(url).catch(()=>{})
  }
  const response = await fetch(url,{integrity:wasmIntegrity})
  if (!response.ok) throw new Error('Runtime download failed')
  const data = await response.arrayBuffer()
  if (data.byteLength !== wasmBytes) throw new Error('Incomplete runtime download')
  // Storage can be limited or disabled. A successful download still works.
  await cache.put(url,new Response(data,{headers:{'Content-Type':'application/wasm'}})).catch(()=>{})
  return data
}

async function inference({id, audio, language, timestamps}) {
  const progress = (message, fraction) => postMessage({id, progress:message, fraction})
  try {
    const checkpoint = forLanguage(language)
    if (model && loaded !== checkpoint) {
      await model.dispose()
      model = null
    }
    if (!model) {
      progress('Loading speech software…')
      const [{env,pipeline},binary] = await Promise.all([
        import((localEngine ? local : upstream) + 'transformers.min.js'), runtimeBytes()
      ])
      if (localEngine) {
        env.remoteHost = local
        env.backends.onnx.wasm.wasmPaths = local
        if (binary) env.backends.onnx.wasm.wasmBinary = binary
      }
      env.allowLocalModels = false
      env.backends.onnx.wasm.numThreads = 1
      const files = new Map()
      let shown = 0
      model = await pipeline('automatic-speech-recognition', checkpoint.name, {
        device:'wasm',dtype:checkpoint.dtype,revision:localEngine ? 'main' : checkpoint.revision,
        progress_callback: e => {
          if (e.status === 'done' && e.file?.endsWith('.onnx') && shown > (language === 'sv' ? 66 : 40)) {
            progress('Starting feedback on this device…')
          }
          if (e.status !== 'progress' || !e.loaded) return
          files.set(e.file,e.loaded)
          const mb = Math.floor([...files.values()].reduce((a,b)=>a+b,0)/1e6)
          if (mb > shown) {
            shown = mb
            progress('Loading speech files · '+mb+' MB',Math.min(1,mb*1e6/checkpoint.modelBytes))
          }
        }
      })
      if (binary) env.backends.onnx.wasm.wasmBinary = undefined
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
