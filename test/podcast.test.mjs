import test from 'node:test'
import assert from 'node:assert/strict'
import { feed, route, cues } from '../app/podcast.mjs'
import { listMeny } from '../hosting/worker.mjs'
import { pauseBounded } from '../app/clips.mjs'

test('publisher show, RSS and episode routing', () => {
  assert.deepEqual(route('https://www.sverigesradio.se/poddar/meny/?from=share'),{feed})
  assert.deepEqual(route(feed),{feed})
  assert.deepEqual(route('https://sverigesradio.se/avsnitt/test'),{feed,path:'/avsnitt/test'})
  assert.throws(() => route('https://other.example/rss/meny'))
})
test('metadata adapter is bounded and fixed to the publisher', async () => {
  const req = new Request('https://example.test/meny?url=https://example.org')
  const result = await listMeny(req, async (url,options) => {
    assert.equal(url,feed)
    assert.equal(options.redirect,'manual')
    return new Response('feed')
  })
  assert.equal(await result.text(),'feed')
  assert.equal((await listMeny(req,async () => new Response(new Uint8Array(5000001)))).status,502)
})
test('use valid timed WebVTT words', () => {
  assert.deepEqual(cues('WEBVTT\n\n00:00:01.200 --> 00:00:02.500\nHej!\n\n00:10.000 --> 00:11.000\nSkip',4),
    [{start:1.2,end:2.5,text:'Hej!',source:'Publisher captions'}])
})
test('a short bounded clip needs quiet edges', () => {
  const samples = new Float32Array(3000).fill(.5,150,2850)
  assert.equal(pauseBounded(samples,1000,{start:0,end:3}),true)
  assert.equal(pauseBounded(samples,1000,{start:.5,end:3}),false)
})

test('publisher refusal returns labeled saved metadata without following redirects', async () => {
  const req = new Request('https://example.test/meny')
  for (const status of [302,403,503]) {
    const result = await listMeny(req, async () => new Response(null,{status}), '<rss/>')
    assert.equal(result.headers.get('X-Feed-Source'), 'saved')
    assert.equal(await result.text(), '<rss/>')
  }
})

import {engineAsset} from '../hosting/worker.mjs'
test('only pinned inference dependencies can be streamed', async () => {
  const response = await engineAsset('/engine/transformers.min.js', async (url,options) => {
    assert.equal(url,'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js')
    assert.equal(options.headers,undefined)
    return new Response('module')
  })
  assert.equal(await response.text(),'module')
  assert.equal((await engineAsset('/engine/unknown.wav')).status,404)
})
test('read example RSS links and external HTTPS feeds', () => {
  const rss = 'http://localhost/practice.rss'
  assert.deepEqual(route(rss,'http://localhost'),{rss})
  assert.deepEqual(route('https://example.test/news.xml'),{rss:'https://example.test/news.xml'})
  assert.throws(() => route('http://example.test/news.xml','http://localhost'))
})
