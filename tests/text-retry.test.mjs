import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../server/config.mjs'
import { generateText, retryDelay, TEXT_RETRY } from '../server/provider.mjs'

const config = loadConfig({ GEMINI_API_KEY: 'fake-test-key-never-sent', CLY_PROVIDER: 'gemini' })
const question = { id: 'q1', topic: 'Linear equations', stem: 'Find x.', section: 'QA' }
const ok = answer => new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ answer }) }] } }] }), { status: 200 })
const busy = (status, headers = {}) => new Response(JSON.stringify({ error: { code: status, status: status === 429 ? 'RESOURCE_EXHAUSTED' : 'UNAVAILABLE', message: 'busy' } }), { status, headers })

test('a rate-limited reply is retried and then succeeds', async () => {
  let calls = 0
  const answer = await generateText(config, { question, message: 'Explain' }, { fetchImpl: async () => (++calls < 2 ? busy(429, { 'retry-after': '0' }) : ok('x = 2')) })
  assert.equal(answer, 'x = 2')
  assert.equal(calls, 2)
})

test('a temporary Google failure is retried at most twice', async () => {
  let calls = 0
  await assert.rejects(generateText(config, { question, message: 'Explain' }, { fetchImpl: async () => { calls++; return busy(503, { 'retry-after': '0' }) } }), error => error.code === 'GEMINI_UNAVAILABLE' && /busy/.test(error.message))
  assert.equal(calls, 1 + TEXT_RETRY.attempts)
})

test('billing, authentication and request errors are never retried', () => {
  for (const category of ['billing_or_tier', 'authentication', 'permission', 'configuration_or_precondition', 'unsupported_location']) {
    assert.equal(retryDelay({ category }, 0, null, 60000), null)
  }
})

test('retry waits follow Retry-After, back off, and never run past the reply timeout', () => {
  assert.equal(retryDelay({ category: 'quota' }, 0, '2', 60000, () => 0.5), 2000)
  assert.equal(retryDelay({ category: 'temporary' }, 1, null, 60000, () => 0.5), 1600)
  assert.equal(retryDelay({ category: 'quota' }, 0, '60', 60000, () => 0.5), TEXT_RETRY.maxWaitMs)
  assert.equal(retryDelay({ category: 'quota' }, 0, null, 2000, () => 0.5), null)
  assert.equal(retryDelay({ category: 'quota' }, TEXT_RETRY.attempts, null, 60000), null)
})
