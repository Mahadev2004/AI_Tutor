import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_VOICE, VOICES, publicConfig } from '../server/public-config.mjs'
import { loadConfig } from '../server/config.mjs'
import { buildLearningProfile, validateLearningPreferencesPatch } from '../server/learner-memory.mjs'

test('learners get Achernar by default, with Charon and Puck as the only alternatives', () => {
  assert.equal(DEFAULT_VOICE, 'Achernar')
  assert.deepEqual(VOICES, ['Achernar', 'Charon', 'Puck'])
  const health = publicConfig(loadConfig({ CLY_PROVIDER: 'mock' }))
  assert.equal(health.voiceName, 'Achernar')
  assert.deepEqual(health.voices, ['Achernar', 'Charon', 'Puck'])
})

test('only the three voices can be saved', () => {
  for (const voice of ['auto', 'Achernar', 'Charon', 'Puck']) assert.deepEqual(validateLearningPreferencesPatch({ preferences: { voice } }), { preferences: { voice } })
  for (const voice of ['Kore', 'Aoede', 'Fenrir', 'Zephyr']) assert.throws(() => validateLearningPreferencesPatch({ preferences: { voice } }), /supported learning preference/)
})

test('a voice saved before 1.13.0 reads as the default and keeps the other preferences', () => {
  const profile = buildLearningProfile({ preferences: { voice: 'Kore', language: 'hi', pace: 'slow' } })
  assert.equal(profile.preferences.voice, 'auto')
  assert.equal(profile.preferences.language, 'hi')
  assert.equal(profile.preferences.pace, 'slow')
  assert.equal(buildLearningProfile({ preferences: { voice: 'Puck' } }).preferences.voice, 'Puck')
  assert.throws(() => buildLearningProfile({ preferences: { language: 'fr' } }), /supported learning preference/)
})
