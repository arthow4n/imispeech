import { compare, wordParts } from './compare.mjs'

// Map alignment back to original text, keeping punctuation and spacing intact.
function marked(text, rows, side, locale) {
  const labels = rows.filter(row => row[side] !== null).map(row => row[2])
  let index = 0
  return wordParts(text, locale).map(({segment, isWordLike}) =>
    ({text:segment, changed:Boolean(isWordLike && labels[index++] !== 'Same')}))
}

export function feedback(expected, heard, locale) {
  const rows = compare(expected, heard, locale)
  if (!rows.length) return null
  const groups = []
  let current
  for (const [reference, take, label] of rows) {
    if (label === 'Same') {
      current = null
      continue
    }
    if (!current) {
      current = {reference:[], take:[]}
      groups.push(current)
    }
    if (reference) current.reference.push(reference)
    if (take) current.take.push(take)
  }
  let summary = 'The words match.'
  if (groups.length) {
    const {reference, take} = groups[0]
    const excerpt = words => '“' + words.slice(0,5).join(' ') + (words.length > 5 ? '…' : '') + '”'
    if (!take.length) summary = excerpt(reference) + ' is missing from the transcript.'
    else if (!reference.length) summary = 'The transcript adds ' + excerpt(take) + '.'
    else summary = 'The recognizer heard ' + excerpt(take) + ' for ' + excerpt(reference) + '.'
    if (!rows.some(row => row[2] === 'Same') && rows.length > 3)
      summary = 'Different words came through. Listen to both takes.'
  }
  return {reference:marked(expected, rows, 0, locale), take:marked(heard, rows, 1, locale),
    groups, summary}
}

// A duration difference is measurable. A cause (vowels, stress, accent) isn't.
export function timing(reference, take) {
  if (!reference || !take) return ''
  const format = value => value.toFixed(1) + ' s'
  const difference = Math.abs(take.span - reference.span)
  if (take.clipped) return 'Loud peaks in your take. Try moving back from the mic.'
  if (difference < Math.max(.36,reference.span * .18)) return 'Similar speaking time.'
  const breaks = data => (data.pauses || []).filter(pause => pause.end-pause.start >= .5).length
  if (breaks(take) > breaks(reference) && take.span > reference.span)
    return 'Your take has an extra pause of at least half a second.'
  return 'Your take sounds about ' + format(difference) +
    (take.span > reference.span ? ' longer.' : ' shorter.')
}
