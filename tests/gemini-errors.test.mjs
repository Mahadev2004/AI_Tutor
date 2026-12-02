import test from 'node:test'
import assert from 'node:assert/strict'
import { geminiFailureFacts, readGeminiFailure } from '../server/gemini-errors.mjs'

test('explicit tier restrictions are distinguishable from a generic 400', () => {
  assert.equal(geminiFailureFacts({ httpStatus: 400, error: { status: 'FAILED_PRECONDITION', message: 'Free tier is not available in your country' } }).category, 'billing_or_tier')
  assert.equal(geminiFailureFacts({ httpStatus: 400 }).category, 'configuration_or_precondition')
  assert.equal(geminiFailureFacts({ closeCode: 1007 }).category, 'configuration_or_precondition')
})
test('key, quota and permission take precedence over generic websocket rejection', () => {
  assert.equal(geminiFailureFacts({ closeCode: 1007, reason: 'API key not valid' }).category, 'authentication')
  assert.equal(geminiFailureFacts({ closeCode: 1007, reason: 'RESOURCE_EXHAUSTED' }).category, 'quota')
  assert.equal(geminiFailureFacts({ closeCode: 1007, reason: 'Your project has been denied access' }).category, 'permission')
})
test('only allowed enum and field facts survive, not a provider message or private data', () => {
  const facts = geminiFailureFacts({ httpStatus: 400, error: { status: 'INVALID_ARGUMENT', message: 'Unsupported field responseJsonSchema PRIVATE_KEY', details: [{ reason: 'PRIVATE_STUDENT_NAME', metadata: { key: 'PRIVATE_KEY' } }] } })
  assert.deepEqual(facts, { category: 'configuration_or_precondition', httpStatus: 400, providerStatus: 'INVALID_ARGUMENT', field: 'responseJsonSchema' })
  assert.doesNotMatch(JSON.stringify(facts), /PRIVATE/)
})
test('structured error body and malformed or oversized body are safely handled', async () => {
  const body = JSON.stringify({ error: { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID', metadata: { secret: 'private' } }] } })
  assert.equal((await readGeminiFailure(new Response(body, { status: 400 }))).category, 'authentication')
  assert.equal((await readGeminiFailure(new Response('not-json', { status: 503 }))).category, 'temporary')
  assert.deepEqual(await readGeminiFailure(new Response('x'.repeat(17000), { status: 429 })), { category: 'quota', httpStatus: 429 })
})
test('an unsupported server region is identified for text and voice, without keeping the message', () => {
  const facts = geminiFailureFacts({ httpStatus: 400, error: { status: 'FAILED_PRECONDITION', message: 'User location is not supported for the API use.' } })
  assert.deepEqual(facts, { category: 'unsupported_location', httpStatus: 400, providerStatus: 'FAILED_PRECONDITION' })
  assert.equal(geminiFailureFacts({ closeCode: 1007, reason: 'User location is not supported for the API use.' }).category, 'unsupported_location')
})
