// Amplitude is useful for timing and finding quiet boundaries. It cannot identify
// a speaker, a phoneme, background music or the quality of someone's pronunciation.
export function frames(samples, rate) {
  const width = Math.max(1, Math.round(rate / 50))
  const levels = new Float32Array(Math.ceil(samples.length / width))
  for (let i = 0; i < levels.length; i++) {
    const start = i * width, end = Math.min(samples.length, start + width)
    let power = 0
    for (let j = start; j < end; j++) power += samples[j] * samples[j]
    levels[i] = Math.sqrt(power / (end - start))
  }
  return { levels, step: width / rate }
}

export function floor(levels) {
  if (!levels.length) return Infinity
  const sorted = levels.slice().sort()
  const quiet = sorted[Math.floor(sorted.length * .12)]
  const loud = Math.max(sorted[Math.floor(sorted.length * .92)], sorted.at(-1) * .09)
  // Bound the influence of room noise so continuous speech still gets through.
  return Math.max(.00018, loud * .072, Math.min(quiet * 2.4, loud * .26))
}

function limits(levels, threshold) {
  let first = 0, last = levels.length - 1
  while (first <= last && levels[first] < threshold) first++
  while (last >= first && levels[last] < threshold) last--
  return [first, last]
}

// Keep quieter consonants for playback. For timing ignore isolated taps and
// trailing breaths that phone noise suppression may remove from only one side.
function speakingSpan(levels,first,last,step,threshold) {
  const active = levels.slice(first,last+1).sort()
  const strong = Math.max(threshold,active[Math.floor(active.length*.92)]*.17)
  let a = first, b = last
  while (a < last && (levels[a] < strong || levels[a+1] < strong)) a++
  while (b > first && (levels[b] < strong || levels[b-1] < strong)) b--
  return (b-a+1)*step
}
export function measure(samples, rate) {
  const { levels, step } = frames(samples, rate)
  const threshold = floor(levels)
  const [first, last] = limits(levels, threshold)
  let active = 0, gap = 0
  const pauses = []
  for (let i = first; i <= last; i++) {
    if (levels[i] < threshold) {
      gap++
      continue
    }
    if (gap * step >= .32) pauses.push({ start:(i - gap) * step, end:i * step })
    active++
    gap = 0
  }
  if (active * step < .16) return null
  let clipped = 0
  for (const value of samples) if (Math.abs(value) >= .995) clipped++
  const duration = samples.length / rate
  const start = first * step, end = Math.min((last + 1) * step, duration)
  const span = speakingSpan(levels,first,last,step,threshold)
  return { start, end, span:span >= .16 ? span : end - start, pauses, clipped:clipped > samples.length * .01,
    padded:{ start:Math.max(0, start - .15), end:Math.min(duration, end + .18) } }
}

export function waveform(samples, count = 64) {
  const bars = []
  let peak = .000001
  for (let i = 0; i < count; i++) {
    const start = Math.floor(i * samples.length / count)
    const end = Math.floor((i + 1) * samples.length / count)
    let energy = 0
    for (let j = start; j < end; j++) energy += samples[j] ** 2
    const level = Math.sqrt(energy / Math.max(1, end - start))
    peak = Math.max(peak, level)
    bars.push(level)
  }
  return bars.map(level => Math.sqrt(level / peak))
}

// Conservative end-of-phrase detector for live mic levels. The user can always
// stop manually. A small click or an initial wait is not a completed take.
export function endpoint(referenceSeconds) {
  let voiced = 0, lastSound = 0, peak = 0, previous = 0
  const wait = Math.min(1.6, Math.max(.95, referenceSeconds * .2))
  return (seconds, rms) => {
    const delta = Math.max(0, Math.min(.1, seconds - previous))
    previous = seconds
    peak = Math.max(peak * .995, rms)
    if (rms >= Math.max(.006, peak * .075)) {
      voiced += delta
      lastSound = seconds
    }
    return voiced >= .24 && seconds - lastSound >= wait && seconds >= Math.min(4, referenceSeconds * .7)
  }
}
