import test from 'node:test'
import assert from 'node:assert/strict'
import { matchesKey } from '../scripts/compare-text-models.mjs'

test('model comparison checks option letters and numeric answers against the key', () => {
  assert.equal(matchesKey('The correct option is (B) because the passage says so.', { providedAnswerKey: 'B' }), true)
  assert.equal(matchesKey('**Answer: C.** The other options distort the claim.', { providedAnswerKey: 'B' }), false)
  assert.equal(matchesKey('So the number of tickets is 41.', { providedAnswerKey: '41' }), true)
  assert.equal(matchesKey('So the number of tickets is 141.', { providedAnswerKey: '41' }), false)
  assert.equal(matchesKey('Order: 3142', { providedAnswerKey: '3142' }), true)
  assert.equal(matchesKey('anything', {}), null)
})
