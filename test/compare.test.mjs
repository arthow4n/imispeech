import test from 'node:test'
import assert from 'node:assert/strict'
import { compare } from '../app/compare.mjs'

test('Swedish case, punctuation, combining marks and distinct vowels', () => {
  assert.deepEqual(compare('Åh, blå!', 'a\u030ah bla', 'sv-SE'),
    [['Åh','åh','Same'], ['blå','bla','Different']])
})
test('keeps later words aligned across gaps', () => {
  assert.deepEqual(compare('vi går nu hem', 'vi nu hem igen', 'sv-SE'),
    [['vi','vi','Same'], ['går',null,'Expected only'], ['nu','nu','Same'],
      ['hem','hem','Same'], [null,'igen','Transcript only']])
})
test('locale-aware casing', () => {
  assert.equal(compare('I', 'ı', 'tr-TR')[0][2], 'Same')
})
test('empty or oversized inputs', () => {
  assert.deepEqual(compare('hej', '...', 'sv'), [])
  assert.throws(() => compare('hej '.repeat(201), 'hej', 'sv'), RangeError)
})

import { feedback, timing } from '../app/feedback.mjs'
test('highlight just the changed Swedish words and preserve each text verbatim', () => {
  const ref = 'Åh, vi går hem nu!'
  const transcript = 'Åh. Vi åker hem då.'
  const result = feedback(ref,transcript,'sv-SE')
  assert.deepEqual(result.reference.filter(p=>p.changed).map(p=>p.text),['går','nu'])
  assert.deepEqual(result.take.filter(p=>p.changed).map(p=>p.text),['åker','då'])
  assert.equal(result.reference.map(p=>p.text).join(''),ref)
  assert.equal(result.take.map(p=>p.text).join(''),transcript)
  assert.equal(result.summary,'The recognizer heard “åker” for “går”.')
})

test('specific observations for adjacent omissions and added words without a score', () => {
  const omission = feedback('Jag vill gärna komma hem.','Jag vill hem.','sv')
  assert.deepEqual(omission.groups,[{reference:['gärna','komma'],take:[]}])
  assert.match(omission.summary,/“gärna komma” is missing/)
  assert.match(feedback('Jag går.', 'Jag går nu.', 'sv').summary,/adds “nu”/)
  assert.equal(feedback('Där!', 'där', 'sv').summary,'The words match.')
  assert.equal(feedback('hej','', 'sv'),null)
  assert.match(timing({span:1.9},{span:2.6}),/0.7 s longer/)
  assert.match(timing({span:2},{span:1.5}),/0.5 s shorter/)
  assert.match(timing({span:2},{span:3,clipped:true}),/Loud peaks/)
  assert.equal(timing(null,{span:1}),'')
})

test('suppress small timing differences and mention long pauses only when measured', () => {
  assert.equal(timing({span:4},{span:4.5}),'Similar speaking time.')
  assert.match(timing({span:3},{span:4,pauses:[{start:1,end:1.6}]}),/extra pause/)
})

test('duration observations wait for agreement between soft and strong edges', () => {
  assert.equal(timing({start:.12,end:2.36,span:2.2},{start:.15,end:2.4,span:1.74}),
    'Similar speaking time.')
  assert.match(timing({start:.1,end:2.1,span:1.9},{start:.1,end:3.1,span:2.9}),/1.0 s longer/)
})

test('flag possible number formatting without treating all numbers as equivalent', () => {
  const digits = feedback('Tåget går om tio minuter.', 'Tåget går om 10 minuter.', 'sv-SE')
  assert.match(digits.summary,/words or digits/)
  assert.deepEqual(digits.groups,[{reference:['tio'],take:['10']}])
  assert.equal(feedback('Route 2','Route 3','en').summary,'The recognizer heard “3” for “2”.')
})
