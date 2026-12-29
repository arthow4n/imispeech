import test from 'node:test'
import assert from 'node:assert/strict'
import { feed, route, cues } from '../app/podcast.mjs'
import { listMeny } from '../hosting/worker.mjs'
import { pauseBounded } from '../app/clips.mjs'

test('publisher show, RSS and episode routing', () => {
  assert.deepEqual(route('https://www.sverigesradio.se/poddar/meny/?from=share'),{feed})
  assert.deepEqual(route(feed),{feed})
  assert.deepEqual(route('https://sverigesradio.se/avsnitt/test'),{feed,path:'/avsnitt/test'})
  assert.deepEqual(route('https://other.example/rss/meny'),{rss:'https://other.example/rss/meny'})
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

import { sentences, publicUrl, broadcaster } from '../app/podcast.mjs'
test('join readable caption fragments at sentence boundaries and respect speaker changes', () => {
  const parts = cues('WEBVTT\n\n1\n00:02.000 --> 00:03.100 align:start\n<v A>Vi vill\n\n2\n00:03.100 --> 00:04.800\n<v A>åka hem.\n\n3\n00:04.900 --> 00:06.100\n<v A>Vad\n\n4\n00:06.100 --> 00:07.400\n<v B>Vi åker nu!',9)
  assert.deepEqual(sentences(parts).map(c=>c.text),['Vi vill åka hem.', 'Vad', 'Vi åker nu!'])
  assert.equal(sentences(parts)[0].start,2)
  assert.equal(sentences(parts)[0].end,4.8)
  assert.equal(parts[0].text,'Vi vill')
})

test('SRT and podcast JSON handle malformed cues and label machine text', () => {
  const srt = '1\r\n00:00:01,300 --> 00:00:02,500\r\n<b>Hej</b> &amp; välkommen!\r\n\r\n2\r\n00:00:03,000 --> 00:00:02,000\r\nBad'
  assert.equal(cues(srt,10)[0].text,'Hej & välkommen!')
  const data = {segments:[{startTime:1,endTime:2,body:'Här'}, {startTime:2.1,endTime:3,body:'är jag!'},
    {startTime:-1,endTime:3,body:'No'},null,{startTime:4,endTime:15,body:'Too long'}]}
  assert.deepEqual(sentences(cues(JSON.stringify(data),16,true)),
    [{start:1,end:3,text:'Här är jag!',source:'Machine captions'}])
  assert.deepEqual(cues('{bad',10),[])
})

test('limit local paths, reject credentials and keep publisher media out of import', () => {
  const origin = 'https://private.example'
  assert.equal(publicUrl('one.mp3',origin+'/voices/feed.rss',origin).href, origin+'/voices/one.mp3')
  assert.equal(publicUrl('/engine/config.json',origin,origin),null)
  assert.equal(publicUrl('javascript:x',origin,origin),null)
  assert.equal(publicUrl('https://user:pass@foo.test/audio.mp3',origin,origin),null)
  assert.equal(broadcaster(new URL('https://static-cdn.sr.se/episode.mp3')),true)
  assert.equal(broadcaster(new URL('https://sr.se.example/file')),false)
  assert.throws(()=>route('https://static-cdn.sr.se/episode.mp3',origin))
})

import {samePage} from '../app/podcast.mjs'
import {forLanguage, swedish, multilingual} from '../app/checkpoint.mjs'
test('an episode page match ignores tracking parameters, keeps the publisher and path', () => {
  const episode = 'https://voice.example/talk/2/'
  assert.equal(samePage(episode,'https://voice.example/talk/2?utm_source=1'),true)
  assert.equal(samePage(episode,'https://another.example/talk/2/'),false)
  assert.equal(samePage(episode,'https://voice.example/talk/23'),false)
  assert.equal(samePage('https://voice.example/?id=1','https://voice.example/?id=2'),false)
  assert.equal(samePage(undefined,episode),false)
})

test('every browser checkpoint and weight variant is pinned in the hosting adapter',async () => {
  assert.equal(forLanguage('sv'),swedish)
  assert.equal(forLanguage('pt'),multilingual)
  for (const model of [swedish,multilingual]) {
    const decoder = model.dtype.decoder_model_merged === 'fp16' ? 'fp16' : 'quantized'
    for (const file of ['tokenizer.json','onnx/encoder_model_quantized.onnx','onnx/decoder_model_merged_'+decoder+'.onnx']) {
      let actual
      const res = await engineAsset('/engine/'+model.name+'/resolve/main/'+file,async url => {
        actual = url
        return new Response('fixture')
      })
      assert.equal(res.status,200)
      assert.equal(actual,'https://huggingface.co/'+model.name+'/resolve/'+model.revision+'/'+file)
    }
  }
})
