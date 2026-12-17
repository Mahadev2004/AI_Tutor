import test from 'node:test'
import assert from 'node:assert/strict'
import { formatClock, minutesLeft, quizStops, stopReached } from '../src/lib/learning-room.ts'

test('the room stops for a quiz about every four minutes and at the end, as the server plans', async () => {
  assert.deepEqual(quizStops(5 * 60), [300])
  assert.deepEqual(quizStops(6 * 60), [240, 360])
  assert.deepEqual(quizStops(8 * 60 + 50), [240, 530])
  assert.deepEqual(quizStops(15 * 60), [240, 480, 720, 900])
  assert.deepEqual(quizStops(0), [])
  const server = await import('../server/learning-room/context.mjs')
  for (const length of [90, 300, 359, 360, 530, 537, 600, 900, 905]) assert.deepEqual(server.quizStops(length), quizStops(length), String(length))
})

test('only playing through a stop reaches it; a seek, a rewind or a done stop does not', () => {
  const stops = quizStops(15 * 60)
  assert.equal(stopReached(stops, 479.8, 480.1, new Set()), 480)
  assert.equal(stopReached(stops, 460, 500, new Set()), null)
  assert.equal(stopReached(stops, 600, 470, new Set()), null)
  assert.equal(stopReached(stops, 479.8, 480.1, new Set([480])), null)
  assert.equal(stopReached(stops, 899.5, 900, new Set([240, 480, 720])), 900)
})

test('the daily allowance shows as Cly minutes left', () => {
  assert.equal(minutesLeft(null), null)
  assert.equal(minutesLeft({ limitTokens: null, usedTokens: 5000, tokensPerMinute: 8000 }), null)
  assert.equal(minutesLeft({ limitTokens: 24000, usedTokens: 0, tokensPerMinute: 8000 }), 3)
  assert.equal(minutesLeft({ limitTokens: 24000, usedTokens: 13000, tokensPerMinute: 8000 }), 1.3)
  assert.equal(minutesLeft({ limitTokens: 24000, usedTokens: 30000, tokensPerMinute: 8000 }), 0)
  assert.equal(formatClock(537), '8:57')
})
