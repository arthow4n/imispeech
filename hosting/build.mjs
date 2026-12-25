// Build from the repo root. No Site identity is needed to build.
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
const types = {mjs:'text/javascript',css:'text/css',html:'text/html',rss:'application/rss+xml',wav:'audio/wav'}
const assets = {}
for (const name of readdirSync('app')) {
  const type = types[name.split('.').pop()]
  if (type) assets['/'+name] = [type,readFileSync('app/'+name,type === 'audio/wav' ? 'base64' : 'utf8')]
}
if (process.argv.includes('--with-catalog')) {
  assets.catalog = readFileSync('dist/meny.xml','utf8')
}
mkdirSync('dist/server',{recursive:true})
writeFileSync('dist/server/index.js',readFileSync('hosting/worker.mjs','utf8')+'\nconst assets = '+JSON.stringify(assets))
