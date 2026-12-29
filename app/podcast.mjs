export const feed = 'https://public-api.sr.se/rss/meny'

// Keep credentials and signed/private user URLs out of any server adapter.
// Unknown URLs are fetched by the browser itself, subject to ordinary CORS.
export function publicUrl(input, base, origin) {
  if (!input?.trim()) return null
  let url
  try { url = new URL(input, base) } catch { return null }
  if (url.username || url.password) return null
  if (url.origin === origin) {
    if (!/^\/(?:practice\.rss|everyday\.wav|swedish\.wav|voices\/[a-z0-9-]+\.(?:rss|mp3|vtt))$/.test(url.pathname)) return null
  } else if (url.protocol !== 'https:') return null
  url.hash = ''
  return url
}

export function broadcaster(url) {
  return /(?:^|\.)(?:sverigesradio\.se|sr\.se|sverigesradio\.com)$/i.test(url.hostname)
}

export function route(input, origin) {
  const url = publicUrl(input, undefined, origin)
  if (!url) throw new Error('Paste an HTTPS podcast feed or audio link.')
  const path = url.pathname.replace(/\/$/, '')
  if (['www.sverigesradio.se','sverigesradio.se'].includes(url.hostname)) {
    if (path === '/poddar/meny') return {feed}
    if (/^\/avsnitt\/[^/]+$/.test(path)) return {feed, path}
  }
  if (url.hostname === 'public-api.sr.se' && path === '/rss/meny') return {feed}
  if (broadcaster(url)) throw new Error('Sveriges Radio audio is unavailable here. Open it with the publisher.')
  if (/\.(mp3|m4a|ogg|oga|wav|opus|aac|flac|webm)$/i.test(path)) return {audio:url.href}
  return {rss:url.href}
}

// Standard HTML feed discovery. Template contents remain inert, so scripts,
// images and other embeds on the show page never become part of the app.
export function advertisedFeed(html, base, origin) {
  const template = document.createElement('template')
  template.innerHTML = html.slice(0,262144).split(/<\/head\s*>/i,1)[0]
  for (const link of template.content.querySelectorAll('link[href]')) {
    const rel = link.getAttribute('rel')?.toLowerCase().split(/\s+/)
    if (!rel?.includes('alternate') || !/^application\/rss\+xml\b/i.test(link.getAttribute('type'))) continue
    const url = publicUrl(link.getAttribute('href'),base,origin)
    if (url && !broadcaster(url)) return url.href
  }
  return null
}

export function samePage(a,b) {
  if (!a || !b) return false
  const key = value => {
    const url = new URL(value)
    for (const name of [...url.searchParams.keys()]) {
      if (/^(utm_.*|fbclid|gclid)$/i.test(name)) url.searchParams.delete(name)
    }
    url.searchParams.sort()
    return url.origin + url.pathname.replace(/\/$/,'') + url.search
  }
  return key(a) === key(b)
}

export function episodes(xml, base, origin) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('This feed format is unsupported.')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror') || !doc.querySelector('rss > channel')) {
    throw new Error('This link is not an RSS feed. Try a podcast feed or an audio file.')
  }
  const result = []
  const seen = new Set()
  for (const item of doc.querySelectorAll('channel > item')) {
    const value = name => item.getElementsByTagName(name)[0]?.textContent.trim().slice(0,350)
    const enclosure = Array.from(item.getElementsByTagName('enclosure')).find(node =>
      !node.getAttribute('type') || /^(audio\/|application\/(ogg|octet-stream))/i.test(node.getAttribute('type')))
    const url = publicUrl(enclosure?.getAttribute('url'),base,origin)
    if (!url || seen.has(url.href)) continue
    seen.add(url.href)
    const track = Array.from(item.getElementsByTagNameNS('*','transcript'))
      .find(node => /^(text\/vtt|application\/(json|x-subrip)|text\/srt)\b/i.test(node.getAttribute('type')))
    const captions = publicUrl(track?.getAttribute('url'),base,origin)?.href
    const link = publicUrl(value('link'),base,origin)?.href
    result.push({title:value('title') || 'Untitled episode', date:value('pubDate'), link, audio:url.href,
      captions, machine:track?.getAttribute('rel') === 'generated'})
    if (result.length === 150) break
  }
  return result
}

function clean(text) {
  return text.replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim()
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_, key) =>
      ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ','#39':"'"})[key])
}

function seconds(stamp) {
  const pieces = stamp.replace(',','.').split(':')
  if (pieces.length < 2 || pieces.slice(-2).some(n => Number(n) >= 60)) return NaN
  return pieces.reduce((sum,n) => sum * 60 + Number(n),0)
}

// Podcasting 2.0 JSON segments, WebVTT and SRT. Preserve supplied text as
// publisher captions rather than presenting it as human-verified speech.
export function cues(input, duration, machine = false) {
  let raw = []
  if (input.trim().startsWith('{')) {
    try {
      const data = JSON.parse(input)
      if (Array.isArray(data.segments)) raw = data.segments
    } catch { return [] }
  } else {
    for (const block of input.trim().split(/\r?\n\s*\r?\n/)) {
      if (/^(NOTE|STYLE|REGION)\b/.test(block)) continue
      const match = block.match(/^([\d:.,]+)\s+-->\s+([\d:.,]+)[^\n]*\n([\s\S]+)/m)
      if (!match) continue
      const speaker = match[3].match(/^<v ([^>]+)>/)?.[1]
      raw.push({startTime:seconds(match[1]), endTime:seconds(match[2]), body:match[3], speaker})
    }
  }
  const result = []
  for (const row of raw) {
    if (!row || typeof row.body !== 'string') continue
    const {startTime:start, endTime:end} = row
    const text = clean(row.body)
    if (typeof start !== 'number' || typeof end !== 'number' || !(start >= 0 && end > start &&
      start < duration && end <= duration + .2) || text.length > 500 || !/[\p{L}\p{N}]/u.test(text)) continue
    const cue = {start,end:Math.min(end,duration),text,source:machine ? 'Machine captions' : 'Publisher captions'}
    if (row.speaker) cue.speaker = String(row.speaker).slice(0,100)
    result.push(cue)
    if (result.length >= 10000) break
  }
  return result.sort((a,b) => a.start - b.start)
}

export function sentences(captions, maxLength = 9.6) {
  const phrases = []
  for (const cue of captions) {
    if (!cue.text || cue.end - cue.start > maxLength || cue.end <= cue.start) continue
    const last = phrases.at(-1)
    const unfinished = last && !/[.?!…！？。]["”’)]?$/u.test(last.text)
    if (unfinished && last.source === cue.source && last.speaker === cue.speaker &&
        cue.start - last.end >= -.05 && cue.start - last.end <= .65 &&
        cue.end - last.start <= maxLength && last.text.length + cue.text.length < 320) {
      last.text += ' ' + cue.text
      last.end = cue.end
    } else {
      phrases.push({...cue})
    }
  }
  return phrases
}
