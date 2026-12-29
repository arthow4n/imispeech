// The publisher's book page and podcast feed both identify this public-domain
// reading. The Internet Archive item is linked directly from the book page.
// Only the two reviewed, spoken Swedish stories are included.
export const book = {
  page:'https://librivox.org/valda-beraettelser-by-selma-lagerloef/',
  rss:'https://librivox.org/rss/17645',
  item:'valda_berattelser_2304_librivox',
  title:'Valda berättelser'
}
const archive = 'https://archive.org/'
export const metadataUrl = archive+'metadata/'+book.item

const stories = {
  '03':{title:'Morbror Ruben', seconds:1335, bytes:10693290, sha1:'eddcc940e0872db856f985f0723662c1630889d7'},
  '01':{title:'Silvergruvan', seconds:2031, bytes:16267328, sha1:'6e50f6d2655170a2ccb3e3090efa587b643dcf7d'}
}
const filename = id => 'valdaberattelser_'+id+'_lagerlof_64kb.mp3'
const media = id => archive+'download/'+book.item+'/'+filename(id)

// Size only narrows the search. The full file hash must match locally before
// any text or timestamps from the index can be used.
export function possibleReading(bytes) {
  for (const [chapter, story] of Object.entries(stories))
    if (story.bytes === bytes) return {chapter,title:story.title}
  return null
}

export function readingLink(input) {
  let url
  try { url = new URL(input) } catch { return null }
  if (url.username || url.password || url.protocol !== 'https:') return null
  const address = (url.origin+url.pathname).replace(/\/$/,'')
  if ([book.page.slice(0,-1),book.rss,archive+'details/'+book.item].includes(address)) return {book:true}
  for (const id of Object.keys(stories)) {
    if (address === media(id) || address === media(id).replace('://archive.org','://www.archive.org')) {
      return {book:true, chapter:id}
    }
  }
  return null
}

export function chapters(data) {
  if (data?.metadata?.identifier !== book.item || !Array.isArray(data.files)) return []
  const items = []
  for (const [id,info] of Object.entries(stories)) {
    const file = data.files.find(f => f.name === filename(id))
    if (file?.sha1 !== info.sha1 || Number(file.size) !== info.bytes) continue
    items.push({title:info.title, seconds:info.seconds, date:data.metadata.date, audio:media(id),
      link:book.page, credit:'librivox', chapter:id})
  }
  return items.sort((a,b) => a.seconds-b.seconds)
}
