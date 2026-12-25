// Measure 20 ms frames. Look for pauses relative to this episode's loudness.
export function segment(samples, rate) {
  const size = Math.round(rate / 50)
  const levels = []
  for (let i = 0; i < samples.length; i += size) {
    let power = 0
    for (let j = i; j < Math.min(i + size, samples.length); j++) power += samples[j] ** 2
    levels.push(Math.sqrt(power / size))
  }
  const sorted = Float32Array.from(levels).sort()
  const peak = sorted.at(-1)
  if (!peak) return []
  const threshold = Math.max(peak * 0.005, sorted[Math.floor(sorted.length * .9)] * .09)
  const clips = []
  let start = 0
  function cut(end) {
    clips.push({ start: start * size / rate, end: Math.min(end * size, samples.length) / rate })
    start = end
  }
  // Favor pauses of at least 320 ms. Retain up to 160 ms of silence on either side.
  for (let i = 0; i < levels.length;) {
    if (levels[i] < threshold) {
      const quiet = i
      while (i < levels.length && levels[i] < threshold) i++
      if (i - quiet >= 16) {
        if (quiet === start || quiet - start >= 75 || i - quiet >= 50 || i === levels.length) {
          if (quiet > start) cut(quiet + 8)
          start = i - 8
        }
      }
    } else {
      i++
    }
    // With no clear pause, choose a low-energy point near eight seconds.
    if (i - start >= 550) {
      let best = start + 400
      const cost = k => levels[k] + levels[k-1] + levels[k+1] + threshold * Math.abs(k-start-400)/100
      for (let k = start + 300; k < start + 500; k++) {
        if (cost(k) < cost(best)) best = k
      }
      cut(best)
    }
  }
  if (levels.slice(start).some(v => v >= threshold)) cut(levels.length)
  return clips
}

// Materialize only the selected interval so native play, seek and replay stay bounded.
export function wav(samples, rate, clip) {
  const source = samples.subarray(Math.round(clip.start * rate), Math.round(clip.end * rate))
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

// A short phrase with quiet edges is easier to loop. This cannot identify speakers.
export function pauseBounded(samples, rate, clip) {
  const duration = clip.end - clip.start
  if (duration < 1.5 || duration > 7) return false
  const start = Math.round(clip.start * rate)
  const end = Math.round(clip.end * rate)
  const width = Math.round(.08 * rate)
  function power(a,b) {
    let sum = 0
    for (let i = a; i < b; i++) sum += samples[i] ** 2
    return sum / (b-a)
  }
  const average = power(start,end)
  return average > .00001 && power(start,start+width) < average * .05 &&
    power(end-width,end) < average * .05
}
