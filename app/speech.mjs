// One reusable worker keeps inference off the UI thread. A recording never leaves the device.
let worker
let next = 0
const pending = new Map()
function reset(reason) {
  worker?.terminate()
  worker = null
  for (const job of pending.values()) job.reject(new Error(reason))
  pending.clear()
}

export async function recognize(blob, locale, progress) {
  const language = new Intl.Locale(locale).language
  const context = new OfflineAudioContext(1, 1, 16000)
  const buffer = await context.decodeAudioData(await blob.arrayBuffer())
  const audio = buffer.getChannelData(0)
  if (!worker) {
    worker = new Worker(new URL('./model.mjs', import.meta.url), {type:'module'})
    worker.onerror = e => reset(e.message || 'The browser could not start the speech engine.')
    worker.onmessage = ({data}) => {
      const job = pending.get(data.id)
      if (!job) return
      if (data.progress) return job.progress(data.progress)
      pending.delete(data.id)
      if (data.error) {
        job.reject(new Error(data.error))
        if (!pending.size) reset(data.error)
      }
      else job.resolve(data.text)
    }
  }
  const id = ++next
  const timeout = setTimeout(() => reset('Speech processing timed out.'), 420000)
  return new Promise((resolve,reject) => {
    pending.set(id, {resolve,reject,progress})
    worker.postMessage({id,audio,language}, [audio.buffer])
  }).finally(() => clearTimeout(timeout))
}
