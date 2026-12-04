import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../server/store.mjs'
import { minutesOnQuestion, questionTone, toneForMinutes, TONE_STEPS } from '../server/tone.mjs'

const MINUTE = 60_000
const question = id => ({ id, topic: 'Triangles', stem: 'A triangle has sides 50, 50 and 80 cm.', answer: '126', mode: 'explain' })

test('tone follows time on the question: soft under 5 minutes, moderate to 15, strict after', () => {
  assert.equal(toneForMinutes(0), 'soft')
  assert.equal(toneForMinutes(4.9), 'soft')
  assert.equal(toneForMinutes(5), 'moderate')
  assert.equal(toneForMinutes(14.9), 'moderate')
  assert.equal(toneForMinutes(15), 'moderate')
  assert.equal(toneForMinutes(15.01), 'strict')
  assert.equal(toneForMinutes(90), 'strict')
  assert.deepEqual({ ...TONE_STEPS }, { moderateAfterMinutes: 5, strictAfterMinutes: 15, streakGapMinutes: 30 })
})

test('time on a question runs from the first message of the current attempt; a long break starts again', () => {
  const now = 100 * MINUTE
  assert.equal(minutesOnQuestion([], now), 0)
  // Messages 8 minutes ago and 2 minutes ago: working on it for 8 minutes.
  assert.equal(minutesOnQuestion([now - 2 * MINUTE, now - 8 * MINUTE], now), 8)
  // A message from yesterday before a 30+ minute break does not count.
  assert.equal(minutesOnQuestion([now - 3 * MINUTE, now - 40 * MINUTE], now), 3)
  // Back after a long break: a fresh, soft start.
  assert.equal(minutesOnQuestion([now - 45 * MINUTE], now), 0)
  // Steady work with short gaps keeps adding up.
  assert.equal(minutesOnQuestion([now - 1, now - 10 * MINUTE, now - 20 * MINUTE, now - 29 * MINUTE], now), 29)
})

test('the store gives each learner and question its own time, from text and voice messages alike', t => {
  let time = 1_800_000_000_000
  const store = createStore(':memory:', { now: () => time })
  t.after(() => store.close())
  for (const id of ['learner-a', 'learner-b']) { store.upsertUser({ id, displayName: id }); store.saveQuestion(id, question('q1')); store.saveQuestion(id, question('q2')) }
  const chat = store.openConversation('learner-a', 'q1')
  const say = (role, mode = 'TEXT') => store.appendMessage('learner-a', chat.id, { role, contentMarkdown: 'x', mode })
  assert.deepEqual(questionTone(store, 'learner-a', 'q1', time), { style: 'soft', minutes: 0 })
  say('USER'); say('ASSISTANT')
  time += 6 * MINUTE; say('USER', 'VOICE')
  assert.deepEqual(questionTone(store, 'learner-a', 'q1', time), { style: 'moderate', minutes: 6 })
  // A new chat on the same question keeps counting.
  const second = store.openConversation('learner-a', 'q1', { newChat: true })
  time += 10 * MINUTE; store.appendMessage('learner-a', second.id, { role: 'USER', contentMarkdown: 'still stuck' })
  assert.deepEqual(questionTone(store, 'learner-a', 'q1', time), { style: 'strict', minutes: 16 })
  // Cly's own replies, other questions and other learners do not count.
  assert.equal(questionTone(store, 'learner-a', 'q2', time).style, 'soft')
  assert.equal(questionTone(store, 'learner-b', 'q1', time).style, 'soft')
  // After a long break the learner starts soft again.
  time += 45 * MINUTE
  assert.equal(questionTone(store, 'learner-a', 'q1', time).style, 'soft')
})
