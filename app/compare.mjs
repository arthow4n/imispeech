export function wordParts(text, locale) {
  const clean = text.normalize('NFC')
  if (Intl.Segmenter) return Array.from(new Intl.Segmenter(locale, {granularity:'word'}).segment(clean))
  return (clean.match(/[\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+/gu) ?? [])
    .map(segment => ({segment, isWordLike:/[\p{L}\p{N}]/u.test(segment)}))
}

function words(text, locale) {
  return wordParts(text, locale).filter(part => part.isWordLike).map(part => part.segment)
}

// Align short phrases by minimum edits. Preserve the original spelling for display.
export function compare(expected, transcript, locale) {
  const a = words(expected, locale)
  const b = words(transcript, locale)
  if (!a.length || !b.length) return []
  if (Math.max(a.length, b.length) > 200) throw new RangeError('Use up to 200 words per phrase.')
  const lower = word => word.toLocaleLowerCase(locale)
  const left = a.map(lower)
  const right = b.map(lower)
  const costs = Array.from({length: a.length + 1}, (_, i) =>
    Array.from({length: b.length + 1}, (_, j) => i + j))
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      costs[i][j] = Math.min(costs[i-1][j] + 1, costs[i][j-1] + 1,
        costs[i-1][j-1] + Number(left[i-1] !== right[j-1]))
    }
  }
  let i = a.length, j = b.length
  const rows = []
  while (i || j) {
    const same = i && j && left[i-1] === right[j-1]
    if (same || (i && j && costs[i][j] === costs[i-1][j-1] + 1)) {
      rows.push([a[--i], b[--j], same ? 'Same' : 'Different'])
    } else if (i && costs[i][j] === costs[i-1][j] + 1) {
      rows.push([a[--i], null, 'Expected only'])
    } else {
      rows.push([null, b[--j], 'Transcript only'])
    }
  }
  return rows.reverse()
}
