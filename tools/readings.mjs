// Optional offline preparation of checksummed public-domain narration. Run in
// Node with a local CPU copy of the same model used by the browser. No uploads.
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync, renameSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { swedish } from '../app/checkpoint.mjs'
import { measure } from '../app/acoustics.mjs'
import { segment, portion, inspectClip } from '../app/clips.mjs'

const rate = 16000
const chapters = [
  ['03','MORBROR RUBEN','KEJSARENS SYN','7857756ea3038c6505f74d39867a6161aee512c3b08cb926bda8e49690d7f56f'],
  ['01','SILVERGRUVAN','BRÖLLOPSMARSCHEN','028625def697db95bee54fcc3a44bdfb44fda9193c518d4603ec9280d0b4008f']
]
// Exact reviewed editions only. In a browser test, the same audio produced
// different word endings across three MediaRecorder takes at this location.
const unstable = new Set(['03/24200'])

const normalize = s => s.normalize('NFC').toLocaleLowerCase('sv-SE').match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? ''

export function bookText(source, title, next) {
  const section = source.split('_'+title+'_')[1]?.split('_'+next+'_')[0]
  if (!section) throw new Error('Unexpected edition')
  return section.split(/\r?\n\s*\r?\n/).filter(p => !/^\s*\[\d+\]/.test(p)).join(' ')
    .replace(/\[\d+\]/g,'').replace(/_/g,'').replace(/\s+/g,' ').trim()
}

export function sentenceIndex(text) {
  const index = new Map()
  for (const match of text.matchAll(/[^.!?]+[.!?]+/gu)) {
    // Dialogue may continue across sentence breaks. Strip the book's speech
    // marks and paragraph dashes so a clip never inherits a dangling quote.
    const original = match[0].replace(/[“”‘"]/gu,'')
      .replace(/(?<!\p{L})['’]|['’](?!\p{L})/gu,'').replace(/^[—\s-]+/u,'').trim()
    const key = normalize(original)
    const length = key.split(' ').length
    if (length >= 4 && length <= 16 && !original.includes('[')) {
      // Ambiguous repeated lines don't provide a reliable location in the text.
      index.set(key,index.has(key) ? null : original)
    }
  }
  return transcript => index.get(normalize(transcript))
}

// Keep enough encoded frames before a cut to prime the MP3 bit reservoir
// and replay the surrounding sentence. No chapter audio enters the output.
export function packetRange(packets, clip, bytes, delay = 0) {
  const first = packets.findLast(packet => Number(packet.pts_time) - delay <= clip.start - 4.65)
  const next = packets.find(packet => Number(packet.pts_time) - delay >= clip.end + 4.25) || {pos:bytes.length}
  if (!first || !next) throw new Error('Not enough context around this sentence')
  const from = Number(first.pos)
  const to = Number(next.pos)
  return {from, to, offset:Number(first.pts_time) - delay,
    hash:createHash('sha256').update(bytes.subarray(from,to)).digest('hex')}
}

// Exercise one common mobile recording format. This is a stability check
// for selecting passages, not a prediction of another speaker's transcript.
function throughOpus(samples) {
  const encoded = execFileSync('ffmpeg',['-v','error','-f','f32le','-ar',String(rate),'-ac','1',
    '-i','pipe:0','-af','adelay=190,apad=pad_dur=1,volume=0.7','-ar','48000',
    '-codec:a','libopus','-b:a','64k','-f','webm','pipe:1'],{input:samples})
  const decoded = execFileSync('ffmpeg',['-v','error','-i','pipe:0','-ar',String(rate),'-ac','1',
    '-f','f32le','pipe:1'],{input:encoded})
  const pcm = new Float32Array(decoded.buffer,decoded.byteOffset,decoded.byteLength/4)
  const stats = measure(pcm,rate)
  return stats ? portion(pcm,rate,stats.padded) : null
}

async function run(directory) {
  const {env,pipeline} = await import(process.env.TRANSFORMERS_PATH || '@huggingface/transformers')
  env.allowRemoteModels = false
  env.localModelPath = process.env.MODEL_ROOT || './models/'
  const recognize = await pipeline('automatic-speech-recognition',swedish.name,
    {device:'cpu', dtype:swedish.dtype,session_options:{intraOpNumThreads:1,interOpNumThreads:1}})
  const volume = readFileSync(join(directory,'stories.txt'),'utf8')
  mkdirSync('dist',{recursive:true})
  const out = {}
  for (const [id, title, next, hash] of chapters) {
    const path = join(directory,id+'.mp3')
    const encoded = readFileSync(path)
    if (createHash('sha256').update(encoded).digest('hex') !== hash) throw new Error('Unknown edition')
    const info = JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','a:0',
      '-show_entries','packet=pts_time,pos:format=start_time','-of','json',path],{maxBuffer:16000000}))
    const printed = sentenceIndex(bookText(volume,title,next))
    const pcm = execFileSync('ffmpeg',['-v','error','-i',path,'-ac','1','-ar',String(rate),'-f','f32le','-'],
      {maxBuffer:150e6})
    const samples = new Float32Array(pcm.buffer,pcm.byteOffset,pcm.byteLength/4)
    const results = []
    const cache = 'dist/chapter-'+id+'.jsonl'
    const cached = new Map(existsSync(cache)
      ? readFileSync(cache,'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [])
    const transcribe = async (key,source) => {
      if (cached.has(key)) return cached.get(key)
      const audio = source()
      if (!audio) return ''
      const output = await recognize(audio,{language:'sv',task:'transcribe',max_new_tokens:96})
      const text = output.text.trim()
      appendFileSync(cache,JSON.stringify([key,text])+'\n')
      return text
    }
    const ranges = segment(samples,rate)
    for (const [i,clip] of ranges.entries()) {
      if (unstable.has(id+'/'+Math.round(clip.start*1000)) ||
          clip.start < 15 || clip.end - clip.start < 1.45 || clip.end - clip.start > 7 ||
          clip.start - (ranges[i-1]?.end ?? clip.start) < .055 || (ranges[i+1]?.start ?? 0) - clip.end < .055 ||
          inspectClip(samples,rate,clip).hint !== 'Quiet edges') continue
      const key = [swedish.revision,JSON.stringify(swedish.dtype),hash,clip.start,clip.end].join('-')
      const excerpt = () => portion(samples,rate,clip)
      const text = printed(await transcribe(key,excerpt))
      if (text && printed(await transcribe(key+'-opus-v1',() => throughOpus(excerpt()))) === text) {
        const slice = packetRange(info.packets,clip,encoded,Number(info.format.start_time))
        results.push({...clip,text,slice})
      }
      if (i % 20 === 0) console.log(id, i, '/', ranges.length, 'agreements',results.length)
    }
    console.log(id,results.length,'passages match the printed edition before and after Opus encoding')
    out[id] = {hash, clips:results}
  }
  // Interruptions leave the last complete index intact.
  writeFileSync('dist/readings.json.tmp',JSON.stringify(out))
  renameSync('dist/readings.json.tmp','dist/readings.json')
  await recognize.dispose()
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run(process.argv[2])
