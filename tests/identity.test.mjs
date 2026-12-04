import test from 'node:test'
import assert from 'node:assert/strict'
import { IDENTITY_RULES, identityReply, isIdentityQuestion } from '../server/conduct.mjs'
import { buildTutorInstruction, DISPLAY_MATH_RULES, TUTOR_RULES } from '../server/policy.mjs'
import { buildDashboardInstruction } from '../server/dashboard.mjs'

const question = { id: 'q1', topic: 'Linear equations', stem: 'If x + y = 10 and y - x = 4, find x.', answer: '3' }

test('Cly introduces itself as Clymber\'s study companion, the original Cly line', () => {
  assert.match(TUTOR_RULES, /^You are Cly, the study companion inside Clymber, a CAT preparation platform/)
  assert.match(IDENTITY_RULES, /You are Cly, the study companion inside Clymber, a CAT preparation platform\./)
  assert.match(IDENTITY_RULES, /cannot share details about the technology behind you/)
  assert.match(IDENTITY_RULES, /Never name, confirm or deny a model/)
})

test('identity rules reach text, voice and dashboard instructions', () => {
  for (const voice of [false, true]) {
    assert.ok(buildTutorInstruction(question, { voice }).includes(IDENTITY_RULES))
    assert.ok(buildDashboardInstruction({ summary: '', tutorProgress: { items: [] }, siteProgress: null, lastDoubt: null }, { voice }).includes(IDENTITY_RULES))
  }
})

test('questions about Cly itself are recognised, maths questions are not', () => {
  for (const text of ['which model you are using', 'which model are you using either gpt or claude', 'are you chatgpt?', 'kya tum gemini ho', 'tum gpt ho kya',
    'who made you', 'tumhe kisne banaya', 'who are you', 'tum kaun ho', 'तुम कौन हो', 'konsa model use karte ho tum', 'are you based on gpt-4?']) {
    assert.equal(isIdentityQuestion(text), true, text)
  }
  for (const text of ['which model should I use, mixture or alligation?', 'who made this question', 'ye question kisne banaya', 'are you sure x = 5?',
    'use the gemini formula?', 'kaun sa option sahi hai', 'which formula is used here', 'what are you doing in step 2', 'explain using google maps distance', 'x'.repeat(200)]) {
    assert.equal(isIdentityQuestion(text), false, text)
  }
})

test('the fixed identity reply names no provider and follows the learner\'s language', () => {
  const english = identityReply('auto', 'which model are you')
  const hinglish = identityReply('auto', 'kya tum gemini ho')
  const dashboard = identityReply('en', 'who made you', { scope: 'dashboard' })
  for (const reply of [english, hinglish, dashboard]) {
    assert.doesNotMatch(reply, /gemini|google|gpt|openai|claude|anthropic/i)
    assert.match(reply, /Cly/)
    assert.match(reply, /Clymber/)
  }
  assert.match(hinglish, /^Main Cly hoon/)
  assert.match(english, /^I'm Cly/)
  assert.match(dashboard, /progress/)
})

test('written replies keep maths symbolic inside sentences and whole on one line', () => {
  assert.match(DISPLAY_MATH_RULES, /\\\(y - x\\\)/)
  assert.match(DISPLAY_MATH_RULES, /never spell an operation or relation in words/)
  assert.match(DISPLAY_MATH_RULES, /Never put each character, number or symbol of an expression on its own line/)
  assert.ok(buildTutorInstruction(question).includes(DISPLAY_MATH_RULES))
  assert.ok(!buildTutorInstruction(question, { voice: true }).includes(DISPLAY_MATH_RULES))
})

test('a text reply to "which model are you" comes from Cly itself, without calling Gemini', async () => {
  const { generateText } = await import('../server/provider.mjs')
  let calls = 0
  const fetchImpl = async () => { calls++; throw new Error('Gemini must not be called') }
  const config = { provider: 'gemini', apiKey: 'fake-test-key-never-used-on-network', textModel: 'test', textTimeoutMs: 1000 }
  const reply = await generateText(config, { question, message: 'which model are you using, gpt or gemini?' }, { fetchImpl })
  assert.match(reply, /^I'm Cly, Clymber's study companion/)
  const dashboard = await generateText(config, { dashboard: { summary: '', tutorProgress: { items: [] } }, message: 'tumhe kisne banaya?' }, { fetchImpl })
  assert.match(dashboard, /^Main Cly hoon/)
  assert.match(dashboard, /progress/)
  const mock = await generateText({ provider: 'mock' }, { question, message: 'are you chatgpt?' })
  assert.match(mock, /^I'm Cly/)
  assert.equal(calls, 0)
  await assert.rejects(generateText(config, { question, message: 'how do I find x?' }, { fetchImpl }))
  assert.equal(calls, 1)
})
