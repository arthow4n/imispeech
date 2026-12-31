import assert from 'node:assert/strict'
import test from 'node:test'
import {execFileSync} from 'node:child_process'
import {cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

test('the release Worker serves the intended UI and refuses unlisted files or uploads', async t => {
  const dir = mkdtempSync(join(tmpdir(),'imispeech-test-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for (const folder of ['app','hosting']) cpSync(new URL('../'+folder,import.meta.url),join(dir,folder),{recursive:true})
  for (const name of ['take.wav','draft.json','debug.mjs']) writeFileSync(join(dir,'app',name),'test only')
  execFileSync(process.execPath,['hosting/build.mjs'],{cwd:dir})
  const {default:worker} = await import(pathToFileURL(join(dir,'dist/server/index.js')).href)
  const base = 'https://practice.example'
  const request = (path,method='GET') => worker.fetch(new Request(base+path,{method}))
  const page = await request('/')
  assert.equal(page.status,200)
  assert.equal(await page.text(),readFileSync(join(dir,'app/index.html'),'utf8'))
  assert.equal(page.headers.get('referrer-policy'),'no-referrer')
  for (const path of ['/take.wav','/draft.json','/debug.mjs','/.openai/hosting.json','/api','/engine/test'])
    assert.equal((await request(path)).status,404,path)
  for (const path of ['/','/swedish.wav','/meny','/engine/transformers.min.js'])
    assert.equal((await request(path,'POST')).status,405)
  for (const name of ['main','model','speech','import','capture','pcm','player','library','add','credits']) {
    const response = await request('/'+name+'.mjs')
    assert.equal(response.status,200)
    assert.match(response.headers.get('Content-Type'),/javascript/)
    for (const [,path] of (await response.text()).matchAll(/from '\.(\/[^']+)'/g))
      assert.equal((await request(path)).status,200,path)
  }
  assert.match(await (await request('/engine.mjs')).text(),/localEngine = true/)
  assert.match(await (await request('/licenses.txt')).text(),/Apache License/)
  const audio = await request('/swedish.wav')
  assert.equal(audio.headers.get('Content-Type'),'audio/wav')
  assert.deepEqual(Buffer.from(await audio.arrayBuffer()),readFileSync(join(dir,'app/swedish.wav')))
  const rss = await (await request('/practice.rss')).text()
  assert.ok(rss.includes('url="'+base+'/everyday.wav"'))
  assert.equal((await request('/swedish.wav','HEAD')).body,null)
})
