import test from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { loadConfig } from '../server/config.mjs'

// The Worker entry imports `cloudflare:workers`; a small stand-in lets Node load it.
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (specifier === 'cloudflare:workers') return { url: 'data:text/javascript,export class DurableObject {}', shortCircuit: true }
  return next(specifier, context)
}`))

const base = { CLY_PROVIDER: 'mock', CLY_DB_PATH: ':memory:' }

test('CLY_VOICE_IDLE_SECONDS defaults to 90 s, 0 turns it off and short values become 30 s', () => {
  assert.equal(loadConfig({ ...base }).voiceIdleMs, 90_000)
  assert.equal(loadConfig({ ...base, CLY_VOICE_IDLE_SECONDS: '0' }).voiceIdleMs, null)
  assert.equal(loadConfig({ ...base, CLY_VOICE_IDLE_SECONDS: '10' }).voiceIdleMs, 30_000)
  assert.equal(loadConfig({ ...base, CLY_VOICE_IDLE_SECONDS: '300' }).voiceIdleMs, 300_000)
  assert.throws(() => loadConfig({ ...base, CLY_VOICE_IDLE_SECONDS: '7200' }))
})

test('the Worker reads the same setting with the same bounds', async () => {
  const { voiceIdleMs } = await import('../cloudflare/cly-worker/src/worker.mjs')
  assert.equal(voiceIdleMs(undefined), 90_000)
  assert.equal(voiceIdleMs('0'), null)
  assert.equal(voiceIdleMs('120'), 120_000)
  assert.equal(voiceIdleMs('5'), 30_000)
  assert.equal(voiceIdleMs('99999'), 3_600_000)
  assert.equal(voiceIdleMs('soon'), 90_000)
})
