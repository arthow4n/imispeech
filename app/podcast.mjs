export const feed = 'https://public-api.sr.se/rss/meny'
export function route(input, origin) {
  const url = new URL(input)
  if (url.origin === origin && url.pathname === '/practice.rss' && !url.username && !url.password)
    return {rss:url.href}
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Use a public HTTPS link.')
  const path = url.pathname.replace(/\/$/, '')
  if (['www.sverigesradio.se','sverigesradio.se'].includes(url.hostname)) {
    if (path === '/poddar/meny') return {feed}
    if (/^\/avsnitt\/[^/]+$/.test(path)) return {feed, path}
  }
  if (url.hostname === 'public-api.sr.se' && path === '/rss/meny') return {feed}
  if (/\.(rss|xml)$/i.test(path)) return {rss:url.href}
  if (/\.(mp3|m4a|ogg|wav|opus|aac|webm)$/i.test(path)) return {audio:url.href}
  throw new Error('Use a Meny show or episode link, the Meny feed, or a direct audio link.')
}

export function episodes(xml, base, origin) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('The episode list could not be read.')
  return Array.from(doc.querySelectorAll('channel > item')).flatMap(item => {
    const value = name => item.getElementsByTagName(name)[0]?.textContent.trim()
    const raw = item.querySelector('enclosure')?.getAttribute('url')
    if (!raw) return []
    let url
    try { url = new URL(raw,base) } catch { return [] }
    if (url.username || url.password) return []
    if (url.protocol !== 'https:' && url.origin !== origin) return []
    const audio = url.href
    const captions = Array.from(item.getElementsByTagNameNS('*','transcript'))
      .find(node => node.getAttribute('type') === 'text/vtt')?.getAttribute('url')
    return [{title:value('title'), date:value('pubDate'), link:value('link'), audio, captions}]
  })
}

export function cues(text, duration) {
  const seconds = stamp => stamp.split(':').reduce((sum,n) => sum*60 + Number(n),0)
  return text.trim().split(/\r?\n\s*\r?\n/).flatMap(block => {
    const match = block.match(/^([\d:.]+) --> ([\d:.]+).*\r?\n([\s\S]+)/m)
    if (!match) return []
    const start = seconds(match[1]), end = seconds(match[2])
    const words = match[3].replace(/<[^>]+>/g,'').trim()
    return words && start >= 0 && end > start && end <= duration + .1
      ? [{start,end,text:words,source:'Publisher captions'}] : []
  })
}
