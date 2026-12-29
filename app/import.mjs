import { segment, inspectClip, portion } from './clips.mjs'
import { route, episodes, cues, sentences, broadcaster, publicUrl } from './podcast.mjs'
import { metadataUrl, chapters, readingLink } from './book.mjs'

export const rate = 16000
const audioLimit = 90 * 1024 * 1024
const textLimit = 5 * 1024 * 1024
const origin = globalThis.location?.origin

export class ImportError extends Error {}

async function request(url, signal, headers) {
  const external = new URL(url,location.href).origin !== origin
  const result = await fetch(url,{credentials:external ? 'omit' : 'same-origin',signal,
    mode:'cors',referrerPolicy:'no-referrer',headers})
  if (!result.ok) throw new ImportError(result.status === 403 || result.status === 401
    ? 'This host restricts access. Choose an audio file you can use.'
    : 'This source is unavailable. Try again or choose a file.')
  return result
}

async function read(response, max, status) {
  const length = Number(response.headers.get('Content-Length'))
  const tooLarge = () => new ImportError(max === audioLimit
    ? 'This download is over 90 MB. Choose a smaller episode.'
    : 'This list is too large to open here.')
  if (length > max) {
    await response.body.cancel()
    throw tooLarge()
  }
  const reader = response.body.getReader()
  const chunks = []
  let size = 0, previous = ''
  while (true) {
    const {value, done} = await reader.read()
    if (done) break
    size += value.length
    if (size > max) {
      await reader.cancel()
      throw tooLarge()
    }
    chunks.push(value)
    const label = length ? Math.min(100,Math.floor(size*100/length))+'%' : (size/1e6).toFixed(1)+' MB'
    if (status && label !== previous) status('Getting audio · '+label)
    previous = label
  }
  return new Blob(chunks)
}

export async function findEpisodes(input, signal, status) {
  const reading = readingLink(input)
  if (reading) {
    status('Finding Swedish stories…')
    const data = await read(await request(metadataUrl,signal),textLimit)
    const items = chapters(JSON.parse(await data.text()))
    if (!items.length) throw new ImportError('These story recordings have changed. Try the Swedish collection.')
    if (reading.chapter) {
      const episode = items.find(item => item.chapter === reading.chapter)
      if (episode) return {episode}
    }
    return {items, message:'Two Swedish stories · LibriVox'}
  }
  let source
  try { source = route(input,origin) } catch (e) { throw new ImportError(e.message) }
  if (source.audio) return {episode:source}
  status('Finding episodes…')
  let response
  if (source.feed) {
    response = await fetch('/meny',{signal,referrerPolicy:'no-referrer'})
    if (!response.ok) throw new ImportError('The Meny list is unavailable. Audio import is restricted by the publisher.')
  } else {
    response = await request(source.rss,signal)
  }
  if (!source.feed && /^audio\//i.test(response.headers.get('Content-Type'))) {
    return {episode:{audio:source.rss,response}}
  }
  const saved = response.headers.get('X-Feed-Source') === 'saved'
  let items
  const text = await (await read(response,textLimit)).text()
  try { items = episodes(text,response.url,origin) } catch (e) { throw new ImportError(e.message) }
  if (!items.length) throw new ImportError('No audio episodes found. Try a different feed or a file.')
  if (source.feed) {
    for (const item of items) item.restricted = true
    const match = source.path && items.find(item => item.link && new URL(item.link).pathname === source.path)
    if (match) items = [match]
    const message = (saved ? 'Saved titles. ' : '') + 'Meny audio can only be opened at Sveriges Radio here.'
    return {items,message}
  }
  return {items,message:'Choose an episode'}
}

export async function decode(bytes) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext
  if (!Offline) throw new ImportError('This browser cannot read audio. Try an up-to-date browser.')
  const buffer = await new Offline(1,1,rate).decodeAudioData(bytes)
  const samples = buffer.getChannelData(0)
  if (buffer.numberOfChannels > 1) {
    const right = buffer.getChannelData(1)
    for (let i=0; i<samples.length; i++) samples[i] = (samples[i]+right[i])*.5
  }
  return samples
}

export function prepareClips(samples, captions = []) {
  const rated = clips => clips.map(clip => ({...clip,...inspectClip(samples,rate,clip)}))
    .filter(clip => clip.rank > 0)
  const timed = rated(captions)
  if (timed.length) return timed
  return rated(segment(samples,rate))
}

// A reviewed chapter can be half an hour long. Load only the chosen
// sentence and its context from the archive, with a checksum for each range.
// If the host serves the complete MP3, check the complete edition instead.
async function clipAudio(pack, clip, signal, status) {
  if (pack.samples) return {samples:pack.samples, offset:0}
  if (pack.windows?.has(clip)) return pack.windows.get(clip)
  const span = clip.slice
  const headers = span ? {Range:'bytes='+span.from+'-'+(span.to-1)} : undefined
  const response = await request(pack.url,signal,headers)
  const partial = response.status === 206 && span
  const bytes = await (await read(response,partial ? 200000 : audioLimit,status)).arrayBuffer()
  if (span && await sha256(bytes) !== (partial ? span.hash : pack.hash)) {
    throw new ImportError('The recording has changed. Choose another story.')
  }
  const samples = await decode(bytes)
  if (signal.aborted) throw signal.reason
  if (!partial) pack.samples = samples
  const result = {samples,offset:partial ? span.offset : 0}
  if (partial) {
    if (pack.windows.size >= 4) pack.windows.delete(pack.windows.keys().next().value)
    pack.windows.set(clip,result)
  }
  return result
}

export async function loadClip(pack,clip,signal,status) {
  const {samples,offset} = await clipAudio(pack,clip,signal,status)
  const start = clip.start-offset, end = clip.end-offset
  if (start < 0 || end > samples.length/rate + .12) throw new ImportError('This clip is outside the recording.')
  const reference = portion(samples,rate,{start,end})
  const around = pack.imported && (start >= 1 || end + 1 < samples.length/rate)
    ? portion(samples,rate,{start:Math.max(0,start-4),end:end+4}) : null
  return {reference,around}
}

async function readingEdition(episode,signal,status) {
  if (!crypto.subtle) return null
  status('Finding complete sentences…')
  const edition = (await (await request('readings.json',signal)).json())[episode.chapter]
  if (!edition?.clips?.length || !edition.clips.every(clip => clip.slice)) return null
  const clips = edition.clips.map(clip => ({...clip, source:'Book text · matched audio',hint:'Sentence'}))
  const pack = {title:episode.title,locale:'sv-SE',credit:'librivox',url:episode.audio,
    windows:new Map(),hash:edition.hash,clips,selected:0}
  status('Getting the first passage…')
  await loadClip(pack,clips[0],signal,status)
  return pack
}

async function referenceTrack(episode, signal, duration) {
  const url = publicUrl(episode.captions,undefined,origin)
  if (!url || broadcaster(url)) return []
  const res = await request(url.href,signal)
  const raw = await (await read(res,textLimit)).text()
  return sentences(cues(raw,duration,episode.machine))
}

async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(digest),byte => byte.toString(16).padStart(2,'0')).join('')
}

export async function importSpeech(episode, locale, signal, status) {
  if (episode.restricted || (episode.audio && broadcaster(new URL(episode.audio)))) {
    throw new ImportError('Sveriges Radio audio is unavailable for clipping. Use a permitted local file.')
  }
  if (episode.chapter) {
    const prepared = await readingEdition(episode,signal,status)
    if (prepared) return prepared
  }
  let file = episode.file
  if (!file) {
    status('Getting audio…')
    const response = episode.response || await request(episode.audio,signal)
    if (response.headers.get('Content-Type')?.includes('text/html')) {
      throw new ImportError('This page does not provide an audio file. Try the feed or choose a file.')
    }
    file = await read(response,audioLimit,status)
  }
  if (!file.size) throw new ImportError('This file is empty. Choose an audio recording.')
  if (file.size > audioLimit) throw new ImportError('Choose audio smaller than 90 MB for this browser.')
  status('Reading audio…')
  const bytes = await file.arrayBuffer()
  if (signal.aborted) throw signal.reason
  let samples
  try { samples = await decode(bytes) } catch (e) {
    if (e instanceof ImportError) throw e
    throw new ImportError('This browser could not decode the audio. Try a shorter MP3 or WAV.')
  }
  status('Finding phrases…')
  const duration = samples.length/rate
  // A failed or malformed transcript must never prevent local playback.
  let captions = []
  try {
    const timeout = AbortSignal.timeout(7000)
    const token = AbortSignal.any ? AbortSignal.any([signal,timeout]) : timeout
    captions = await referenceTrack(episode,token,duration)
  } catch { /* Infer missing reference text on this device. */ }
  if (signal.aborted) throw signal.reason
  const clips = prepareClips(samples,captions)
  if (!clips.length) throw new ImportError('No clear audio found. Try another recording.')
  const best = clips.reduce((a,b) => a.rank >= b.rank ? a : b)
  return {title:episode.title || file.name || 'Imported audio', locale:episode.chapter ? 'sv-SE' : locale,
    credit:episode.credit || 'import', samples, clips, selected:clips.indexOf(best)}
}
