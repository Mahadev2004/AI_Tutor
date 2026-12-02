import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTutorInstruction } from '../server/policy.mjs'
import { teachingStyleInstruction, TEACHING_STYLES } from '../server/teaching-style.mjs'

const question = { id: 'q-pace', topic: 'Progressions', stem: 'Find k.', answer: '29', solution_steps: ['Sum both sides.'] }

test('explanations are step by step and tied to the question, not capped at a few sentences', () => {
  const prompt = buildTutorInstruction(question, { mode: 'explain' })
  assert.match(prompt, /patient, clear CAT tutor/)
  assert.match(prompt, /explain why it is true step by step/)
  assert.match(prompt, /actual numbers from the question/)
  assert.match(prompt, /every step with its reason/)
  assert.match(prompt, /complete, step-by-step solution/)
  assert.doesNotMatch(prompt, /2 to 5 short sentences|compact worked solution|concise CAT tutor/)
  // A learner who wants it short still gets it short.
  assert.match(prompt, /asks for a short answer, or their saved approach is concise, keep it short/)
})

test('spoken replies use a slower teaching pace and break long solutions into parts', () => {
  const voice = buildTutorInstruction(question, { voice: true })
  assert.match(voice, /calm, unhurried teaching pace, noticeably slower than casual conversation/)
  assert.match(voice, /Slow down further for numbers, fractions, equations and the final answer/)
  assert.match(voice, /explain two or three steps, then briefly ask whether to continue/)
  const text = buildTutorInstruction(question, { voice: false })
  assert.doesNotMatch(text, /SPOKEN REPLY/)
})

test('every teaching style asks for an unhurried pace', () => {
  for (const { id } of TEACHING_STYLES) assert.match(teachingStyleInstruction(id), /measured pace|unhurried/, id)
  assert.match(teachingStyleInstruction('strict'), /strict never means rushed/)
})
