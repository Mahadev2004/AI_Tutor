import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../server/config.mjs'

test('visual-preview origins are restricted to explicit mock development mode', () => {
  const origins = ['http://127.0.0.1:4173', 'http://localhost:4173', 'http://terminal.local:4173']
  for (const env of [
    { CLY_PROVIDER: 'mock' },
    { CLY_PROVIDER: 'mock', CLY_DEV: '1' },
    { CLY_PROVIDER: 'mock', CLY_UI_PREVIEW: '1' },
    { CLY_PROVIDER: 'gemini', CLY_DEV: '1', CLY_UI_PREVIEW: '1' },
  ]) {
    const config = loadConfig(env)
    for (const origin of origins) assert.equal(config.allowedOrigins.has(origin), false)
  }
  const preview = loadConfig({ CLY_PROVIDER: 'mock', CLY_DEV: '1', CLY_UI_PREVIEW: '1' })
  assert.equal(preview.host, '127.0.0.1')
  for (const origin of origins) assert.equal(preview.allowedOrigins.has(origin), true)
  assert.equal(preview.allowedOrigins.has('https://unrelated.example'), false)
})
