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
