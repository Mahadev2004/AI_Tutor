import test from 'node:test'
import assert from 'node:assert/strict'
import { formatClock, minutesLeft, quizStops, stopReached } from '../src/lib/learning-room.ts'

test('the room stops for a quiz about every nine minutes and at the end', () => {
  assert.deepEqual(quizStops(5 * 60), [300])
  assert.deepEqual(quizStops(10 * 60), [600])
  assert.deepEqual(quizStops(11 * 60), [540, 660])
  assert.deepEqual(quizStops(15 * 60), [540, 900])
  assert.deepEqual(quizStops(20 * 60), [540, 1080, 1200])
  assert.deepEqual(quizStops(0), [])
})

test('only playing through a stop reaches it; a seek, a rewind or a done stop does not', () => {
  const stops = quizStops(15 * 60)
  assert.equal(stopReached(stops, 539.8, 540.1, new Set()), 540)
  assert.equal(stopReached(stops, 520, 560, new Set()), null)
  assert.equal(stopReached(stops, 600, 530, new Set()), null)
  assert.equal(stopReached(stops, 539.8, 540.1, new Set([540])), null)
  assert.equal(stopReached(stops, 899.5, 900, new Set([540])), 900)
})

test('the daily allowance shows as Cly minutes left', () => {
  assert.equal(minutesLeft(null), null)
  assert.equal(minutesLeft({ limitTokens: null, usedTokens: 5000, tokensPerMinute: 8000 }), null)
  assert.equal(minutesLeft({ limitTokens: 24000, usedTokens: 0, tokensPerMinute: 8000 }), 3)
  assert.equal(minutesLeft({ limitTokens: 24000, usedTokens: 13000, tokensPerMinute: 8000 }), 1.3)
  assert.equal(minutesLeft({ limitTokens: 24000, usedTokens: 30000, tokensPerMinute: 8000 }), 0)
  assert.equal(formatClock(537), '8:57')
})
