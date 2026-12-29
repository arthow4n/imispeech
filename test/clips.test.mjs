import test from 'node:test'
import assert from 'node:assert/strict'
import { segment } from '../app/clips.mjs'

test('skip long silence, retain pauses around phrases and preserve timestamps', () => {
  const audio = new Float32Array(12000)
  audio.fill(.3, 1000, 4000)
  audio.fill(.2, 6000, 9000)
  assert.deepEqual(segment(audio, 1000), [
    {start: .84, end: 4.16}, {start: 5.84, end: 9.16}
  ])
})
test('continuous audio is covered without gaps', () => {
  const clips = segment(new Float32Array(32000).fill(.25), 1000)
  assert.equal(clips[0].start, 0)
  assert.equal(clips.at(-1).end, 32)
  clips.forEach(({start,end}, i) => {
    assert.ok(end - start <= 11)
    if (i) assert.equal(start, clips[i-1].end)
  })
})
test('silence produces no clips', () => {
  assert.deepEqual(segment(new Float32Array(5000), 1000), [])
})

import { endpoint, frames, measure, waveform } from '../app/acoustics.mjs'
import { inspectClip, portion, wav } from '../app/clips.mjs'

test('a short breath stays within one phrase, a pronounced pause separates ideas', () => {
  const samples = new Float32Array(7500).fill(.15,500,7100)
  samples.fill(.0005,2100,2460)
  samples.fill(.002,4000,4920)
  const clips = segment(samples,1000)
  assert.equal(clips.length,2)
  assert.ok(clips[0].start < .5 && clips[0].end >= 4 && clips[0].end <= 4.2)
  assert.ok(clips[1].start > 4.7 && clips[1].start < 4.92)
  assert.equal(inspectClip(samples,1000,clips[0]).hint,'Quiet edges')
})

test('measure the span without the wait at either end, including interior pauses', () => {
  const a = new Float32Array(4500).fill(.09,1700,4000)
  a.fill(0,2000,2500)
  const info = measure(a,1000)
  assert.ok(Math.abs(info.span - 2.3) < 1e-6)
  assert.deepEqual(info.pauses,[{start:2,end:2.5}])
  assert.ok(info.padded.start < 1.7 && info.padded.end > 4)
  assert.equal(info.clipped,false)
  assert.equal(measure(new Float32Array(10000),1000),null)
  assert.equal(measure(new Float32Array(1000).fill(.2,10,20),1000),null)
  assert.equal(measure(a.fill(1,1900,2100),1000).clipped,true)
})

test('live endpoint ignores the initial wait and a click, then waits past a breath', () => {
  const done = endpoint(3)
  for (let n=1; n<=100; n++) {
    const voiced = n === 2 || (n > 40 && n < 60) || (n >= 72 && n < 85)
    assert.equal(done(n * .05, voiced ? .06 : .001),false)
  }
  assert.equal(done(5.3,.001),true)
})

test('real waveform, final partial frame, bounded PCM export', async () => {
  const data = new Float32Array(1001).fill(.5,500)
  assert.deepEqual(waveform(data,2),[0,1])
  assert.equal(frames(data,1000).levels.at(-1),.5)
  const span = {start:.5,end:.95}
  assert.equal(portion(data,1000,span).length,450)
  const bytes = new DataView(await wav(data,1000,span).arrayBuffer())
  assert.equal(bytes.getUint32(40,true),900)
  assert.equal(bytes.byteLength,944)
})

test('clips stay ordered and bounded for varying pauses and speech lengths', () => {
  let seed = 12
  const random = () => ((seed = seed * 16807 % 2147483647) / 2147483647)
  for (let i=0; i<30; i++) {
    const rate = 1000
    const data = new Float32Array(Math.floor(random() * 90000)).fill(.2)
    for (let j=0; j<20; j++) {
      const start = Math.floor(random() * data.length)
      data.fill(0,start,start+Math.floor(random()*1700))
    }
    let previous = 0
    for (const {start,end} of segment(data,rate)) {
      assert.ok(start >= previous && end <= data.length / rate && end > start)
      assert.ok(end - start <= 9.601)
      previous = end
    }
  }
})

test('a trailing breath can survive replay without inflating the timing comparison', () => {
  const voice = new Float32Array(3500).fill(.15,180,1700)
  const breath = voice.slice().fill(.015,1880,2300)
  const recorded = measure(voice,1000), source = measure(breath,1000)
  assert.equal(recorded.span,source.span)
  assert.ok(source.padded.end > 2.3)
})
