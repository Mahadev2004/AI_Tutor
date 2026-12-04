import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { startupEnvironment } from '../scripts/charon-test-profile.mjs'
import { loadConfig, ROOT } from '../server/config.mjs'

test('Charon testing isolates a website configuration while retaining its key, models, port and timeouts', () => {
  const env = Object.freeze({
    CLY_MODE: 'site', CLY_PROVIDER: 'mock', CLY_VOICE: 'Puck', CLY_HOST: '0.0.0.0',
    CLY_PORT: '9341', CLY_PUBLIC_ORIGIN: 'https://clymber.example', CLY_DB_PATH: '/website/runtime/production.sqlite',
    CLY_DEV: '1', CLY_UI_PREVIEW: '1', CLY_SITE_SECRET: 'test-only-site-secret-at-least-32-characters',
    GEMINI_API_KEY: 'fake-test-key-never-used-on-network',
    CLY_TEXT_MODEL: 'gemini-3.8-flash', CLY_LIVE_MODEL: 'gemini-3.1-flash-live-preview',
    CLY_TEXT_TIMEOUT_MS: '70000', CLY_VOICE_MAX_SECONDS: '240',
  })
  const testEnv = startupEnvironment(env, ['--charon-test'])
  const config = loadConfig(testEnv)
  assert.equal(config.mode, 'demo')
  assert.equal(config.provider, 'gemini')
  assert.equal(config.voiceName, 'Charon')
  assert.equal(config.host, '127.0.0.1')
  assert.equal(config.port, 9341)
  assert.equal(config.publicOrigin, 'http://localhost:9341')
  assert.equal(config.secureCookie, false)
  assert.deepEqual([...config.allowedOrigins].sort(), [
    'http://localhost:9341', 'http://127.0.0.1:9341', 'http://[::1]:9341',
  ].sort())
  assert.equal(config.databasePath, resolve(ROOT, 'runtime/charon-test.sqlite'))
  assert.equal(config.apiKey, env.GEMINI_API_KEY)
  assert.equal(config.textModel, env.CLY_TEXT_MODEL)
  assert.equal(config.liveModel, env.CLY_LIVE_MODEL)
  assert.equal(config.textTimeoutMs, 70000)
  assert.equal(config.voiceMaxMs, 240000)
  assert.equal(testEnv.CLY_DEV, '0')
  assert.equal(testEnv.CLY_UI_PREVIEW, '0')
  assert.equal(env.CLY_MODE, 'site', 'The input configuration must not be changed.')
  assert.equal(env.CLY_DB_PATH, '/website/runtime/production.sqlite')
})

test('Charon profile uses localhost defaults without silently substituting mock when a key is missing', () => {
  const config = loadConfig(startupEnvironment({}, ['--charon-test']))
  assert.equal(config.port, 8787)
  assert.equal(config.publicOrigin, 'http://localhost:8787')
  assert.equal(config.provider, 'gemini')
  assert.equal(config.apiKey, '')
  assert.equal(config.voiceName, 'Charon')
})

test('Charon testing and explicit mock mode are incompatible in either argument order', () => {
  for (const args of [['--charon-test', '--mock'], ['--mock', '--charon-test']]) {
    assert.throws(() => startupEnvironment({}, args), /Do not combine --charon-test with --mock/)
  }
})

test('ordinary startup keeps its original configuration and explicit mock behavior', () => {
  const env = Object.freeze({ CLY_MODE: 'demo', CLY_PROVIDER: 'gemini', CLY_VOICE: 'Kore', CLY_DB_PATH: 'runtime/existing.sqlite' })
  assert.equal(startupEnvironment(env, []), env)
  assert.deepEqual(startupEnvironment(env, ['--mock']), { ...env, CLY_PROVIDER: 'mock' })
  assert.equal(env.CLY_PROVIDER, 'gemini')
  assert.equal(loadConfig(startupEnvironment(env, [])).databasePath, resolve(ROOT, env.CLY_DB_PATH))
})

test('Charon test profile preserves validation errors for unsupported models and invalid configured ports', () => {
  assert.throws(() => loadConfig(startupEnvironment({ CLY_PORT: '65536' }, ['--charon-test'])), /CLY_PORT/)
  assert.throws(() => loadConfig(startupEnvironment({ CLY_LIVE_MODEL: 'unknown-model' }, ['--charon-test'])), /CLY_LIVE_MODEL/)
  assert.throws(() => loadConfig(startupEnvironment({ CLY_TEXT_MODEL: 'unknown-model' }, ['--charon-test'])), /CLY_TEXT_MODEL/)
})
