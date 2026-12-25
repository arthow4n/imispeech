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
