// One worker and one queue for the model. The adapter accepts only local PCM.
// Keep the original samples available for instant replay and same-take retries.
let worker, next = 0
const pending = new Map()
function reset(reason) {
  worker?.terminate()
  worker = null
  for (const job of pending.values()) job.reject(new Error(reason))
  pending.clear()
}

function start() {
  if (worker) return
  worker = new Worker(new URL('./model.mjs', import.meta.url), {type:'module'})
  worker.onerror = () => reset('The browser could not start speech recognition.')
  worker.onmessage = ({data}) => {
    const job = pending.get(data.id)
    if (!job) return
    if (data.progress) return job.progress?.(data.progress,data.fraction)
    if (data.reset) return reset(data.error)
    pending.delete(data.id)
    if (data.error) job.reject(new Error(data.error))
    else job.resolve(data)
  }
}

// Load the small app worker while online. Its recognition library and model
// stay unloaded until the learner plays, imports or records speech.
export function primeWorker() {
  if (window.Worker && window.WebAssembly) {
    try { start() } catch { /* Report the failure on demand, with a retry. */ }
  }
}

async function run(samples, locale, progress, timestamps = false) {
  if (!window.Worker || !window.WebAssembly) throw new Error('On-device recognition is unavailable in this browser.')
  try { start() } catch { throw new Error('The browser blocked the speech worker.') }
  const language = new Intl.Locale(locale).language
  const id = ++next
  const timeout = setTimeout(() => reset('Recognition timed out. Check your connection and retry.'),240000)
  const audio = samples?.slice()
  return new Promise((resolve,reject) => {
    pending.set(id, {resolve,reject,progress})
    worker.postMessage({id,audio,language,timestamps},audio ? [audio.buffer] : [])
  }).finally(() => {
    clearTimeout(timeout)
    pending.delete(id)
  })
}

export const warmup = (locale, progress) => run(null,locale,progress)
export async function recognize(samples, locale, progress, timestamps) {
  return run(samples,locale,progress,timestamps)
}
