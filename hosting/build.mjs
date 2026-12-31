// Build the portable static app and the hosting adapter from the same files.
// No Site identity, network connection or speech library is required to build.
import {mkdirSync,readFileSync,lstatSync,writeFileSync, mkdtempSync, renameSync, rmSync} from 'node:fs'
import {join} from 'node:path'
const types = {mjs:'text/javascript',css:'text/css',html:'text/html',rss:'application/rss+xml',
  wav:'audio/wav',mp3:'audio/mpeg',vtt:'text/vtt',json:'application/json',svg:'image/svg+xml',txt:'text/plain'}
const assets = {}
mkdirSync('dist/server',{recursive:true})
const stage = mkdtempSync('dist/static-')
function include(source, name) {
  const type = types[name.split('.').pop()]
  if (!type || !lstatSync(source).isFile()) throw new Error('Unexpected asset '+name)
  const contents = readFileSync(source)
  writeFileSync(join(stage,name),contents)
  assets['/'+name] = [type,contents.toString(type.startsWith('audio/') ? 'base64' : 'utf8')]
}
// Never sweep developer recordings, drafts, temporary files or symlinks into
// a release. New assets must be named explicitly.
const files = [
  'index.html','mark.svg','style.css','library.json','readings.json','licenses.txt',
  'practice.rss','everyday.wav','swedish.wav',
  ...['acoustics','add','book','capture','checkpoint','clips','compare','credits','engine',
      'feedback','import','library','main','model','pcm','player','podcast','speech'].map(name=>name+'.mjs')
]
for (const name of files) include('app/'+name,name)
if (process.argv.includes('--with-voices')) {
  mkdirSync(join(stage,'voices'))
  const directory = 'dist/voices/'
  const catalog = JSON.parse(readFileSync(directory+'library.json','utf8'))
  // Do not copy raw audio, caches or arbitrary files from a developer's workspace.
  const approved = new Set(['everyday','opinions','stories','expressions','debate'])
  for (const pack of catalog) {
    if (!approved.delete(pack.id) || pack.url !== 'voices/'+pack.id+'.mp3') {
      throw new Error('Unexpected collection')
    }
    for (const extension of ['mp3','vtt']) {
      const name = pack.id+'.'+extension
      include(directory+name,'voices/'+name)
    }
  }
  include(directory+'library.json','library.json')
  include(directory+'swedish.rss','voices/swedish.rss')
}
if (process.argv.includes('--with-readings')) include('dist/readings.json','readings.json')
if (process.argv.includes('--with-catalog')) assets.catalog = readFileSync('dist/meny.xml','utf8')
const engine = 'export const localEngine = true\n'
assets['/engine.mjs'] = ['text/javascript',engine]
if (process.argv.includes('--local-engine')) writeFileSync(join(stage,'engine.mjs'),engine)
writeFileSync('dist/server/index.js',readFileSync('hosting/worker.mjs','utf8')+'\nconst assets = '+JSON.stringify(assets))
rmSync('dist/public',{recursive:true,force:true})
renameSync(stage,'dist/public')
