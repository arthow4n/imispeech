// Run the exact built Worker with Node for browser QA. The private hosting
// manifest stays outside this repository. No user attachments are served.
import { createServer as http } from 'node:http'
import { createServer as https } from 'node:https'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import app from '../dist/server/index.js'

const option = name => {
  const index = process.argv.indexOf('--'+name)
  return index < 0 ? undefined : process.argv[index+1]
}
const host = option('host') || '127.0.0.1'
const port = Number(option('port') || process.env.PORT || 3000)

const tls = option('test-tls')
if (tls && host !== '127.0.0.1') throw new Error('Test certificates require loopback')
const server = tls ? https({
  key:readFileSync(join(tls,'local.key')),cert:readFileSync(join(tls,'local.pem'))
}) : http()
server.on('request',async (req,res) => {
  try {
    if (!['GET','HEAD'].includes(req.method)) {
      res.writeHead(405).end()
      return
    }
    const url = new URL(req.url,(tls ? 'https://' : 'http://')+req.headers.host)
    if (req.headers['x-forwarded-proto'] === 'https') url.protocol = 'https:'
    const result = await app.fetch(new Request(url,{method:req.method}))
    res.writeHead(result.status,Object.fromEntries(result.headers))
    if (result.body) await pipeline(Readable.fromWeb(result.body),res)
    else res.end()
  } catch {
    if (!res.headersSent) res.writeHead(502)
    res.end()
  }
})
server.listen(port,host,()=>console.log('Serving the ImiSpeech Worker on port',server.address().port))
