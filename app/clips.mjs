import { frames, floor, measure } from './acoustics.mjs'

export function portion(samples, rate, {start, end}) {
  return samples.subarray(Math.round(start * rate), Math.round(end * rate))
}

// Keep useful pauses inside a sentence. Prefer a pronounced pause over the
// first available gap. When there's no gap, split at a nearby energy minimum.
export function segment(samples, rate) {
  const {levels, step} = frames(samples, rate)
  const threshold = floor(levels)
  const max = Math.round(9.6 / step)
  const pad = Math.round(.16 / step)
  const cuts = []
  let first, last
  for (let i = 0; i < levels.length; i++) {
    if (levels[i] < threshold) continue
    if (first === undefined) first = i
    if (last !== undefined && (i - last - 1) * step >= .22) {
      const gap = i - last - 1
      const keep = Math.min(pad, Math.floor(gap / 2))
      cuts.push({end:last + 1 + keep, next:i - keep, gap:gap * step})
    }
    last = i
  }
  if (first === undefined) return []
  const clips = []
  const finish = Math.min(levels.length, last + 1 + pad)
  let start = Math.max(0, first - pad)
  let cursor = 0
  while (start < finish) {
    while (cursor < cuts.length && cuts[cursor].end <= start) cursor++
    let cut, best = -Infinity
    for (let i = cursor; i < cuts.length; i++) {
      const option = cuts[i]
      if (option.end > start + max) break
      const length = (option.end - start) * step
      if (option.gap >= .68) {
        if (!cut || length <= 7.5) cut = option
        break
      }
      // A breath is a weak signal. Don't break up a short, continuous thought.
      if (length < 1.6 || (finish - option.next) * step < 1) continue
      if (finish - start < max && option.gap < .47) continue
      const score = option.gap * 5 - Math.abs(length - 4.5) * .27
      if (score > best) {
        cut = option
        best = score
      }
    }
    if (!cut && finish - start > max) {
      const target = start + Math.round(6 / step)
      let end = target
      const cost = i => levels[i - 1] + levels[i] + levels[i + 1] +
        Math.abs(i - target) * threshold * step
      for (let i = start + Math.round(4 / step); i <= start + Math.round(8.4 / step); i++) {
        if (cost(i) < cost(end)) end = i
      }
      cut = {end, next:end}
    }
    const end = cut?.end ?? finish
    if ((end - start) * step >= .45) {
      clips.push({start:start * step, end:Math.min(end * step, samples.length / rate)})
    }
    start = cut?.next ?? finish
  }
  return clips
}

// Suitability is only an ordering hint. Never certify the source as clean
// single-speaker speech based on energy alone.
export function inspectClip(samples, rate, clip) {
  const data = portion(samples, rate, clip)
  const stats = measure(data, rate)
  if (!stats) return {rank:0, hint:'Little sound'}
  const seconds = data.length / rate
  const quiet = stats.start >= .06 && stats.end <= seconds - .06
  if (stats.clipped) return {rank:1, hint:'Loud peaks'}
  if (seconds < 1 || seconds > 8.5) return {rank:1, hint:'Check cut'}
  if (clip.text && /[.?!…！？。]["”’)]?$/u.test(clip.text))
    return {rank:quiet ? 5 : 4, hint:'Sentence'}
  return quiet ? {rank:3, hint:'Quiet edges'} : {rank:2, hint:'Check cut'}
}

export function pauseBounded(samples, rate, clip) {
  return inspectClip(samples,rate,clip).hint === 'Quiet edges'
}

// Materialize only the selected interval so native play, seek and replay stay bounded.
export function wav(samples, rate, clip) {
  const source = portion(samples, rate, clip)
  const bytes = new DataView(new ArrayBuffer(44 + source.length * 2))
  function label(offset, text) {
    for (let i = 0; i < text.length; i++) bytes.setUint8(offset + i, text.charCodeAt(i))
  }
  label(0, 'RIFF')
  bytes.setUint32(4, bytes.byteLength - 8, true)
  label(8, 'WAVEfmt ')
  bytes.setUint32(16, 16, true)
  bytes.setUint16(20, 1, true)
  bytes.setUint16(22, 1, true)
  bytes.setUint32(24, rate, true)
  bytes.setUint32(28, rate * 2, true)
  bytes.setUint16(32, 2, true)
  bytes.setUint16(34, 16, true)
  label(36, 'data')
  bytes.setUint32(40, source.length * 2, true)
  source.forEach((value, i) => bytes.setInt16(44 + 2*i, Math.max(-1, Math.min(1, value))*32767, true))
  return new Blob([bytes], {type:'audio/wav'})
}
