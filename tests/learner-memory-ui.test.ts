import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CLY_VOICES, offeredVoices, displayedTeachingChoices, ClyLearningSummary, ClyExplanationFeedback, voiceLabel } from '../src/components/ai-companion/ClyLearningPreferences'
import type { LearningProfile } from '../src/lib/cly-api'

function profile(overrides: Partial<LearningProfile['preferences']> = {}): LearningProfile {
  return {
    enabled: true,
    preferences: { approach: 'auto', language: 'hi', pace: 'slow', teachingStyle: 'soft', voice: 'auto', ...overrides },
    recommendation: { approach: 'example_first', source: 'feedback', evidenceCount: 3 },
    evidence: { ratedReplies: 4, helpful: 3, notHelpful: 0, incorrect: 1, approaches: [{ approach: 'example_first', helpful: 3, notHelpful: 0 }], scope: 'account' },
    updatedAt: '2026-12-02T12:00:00.000Z',
  }
}

test('the tone shows as automatic and the voice comes from the host fallback, never from a saved style', () => {
  const value = profile()
  const before = structuredClone(value)
  const choice = displayedTeachingChoices(value, {}, { fallbackTeachingStyle: 'moderate', fallbackVoice: 'Charon' })
  assert.deepEqual(choice, { language: 'hi', teachingStyle: 'auto', voice: 'Charon' })
  assert.deepEqual(value, before)
})

test('a deliberate temporary tone or voice beats defaults, a tone never changes the voice, and Match me can override saved Hindi', () => {
  const value = profile({ voice: 'Kore' })
  assert.deepEqual(displayedTeachingChoices(value, { teachingStyle: 'strict', language: 'auto' }, {}), { language: 'auto', teachingStyle: 'strict', voice: 'Kore' })
  assert.deepEqual(displayedTeachingChoices(value, { teachingStyle: 'strict', voice: 'Charon' }, {}), { language: 'hi', teachingStyle: 'strict', voice: 'Charon' })
})

test('Achernar is the default voice and a voice no longer offered falls back to it', () => {
  assert.deepEqual(CLY_VOICES, ['Achernar', 'Charon', 'Kore'])
  assert.equal(displayedTeachingChoices(profile(), {}, {}).voice, 'Achernar')
  assert.equal(displayedTeachingChoices(profile({ voice: 'Puck' }), {}, {}).voice, 'Achernar')
  assert.equal(displayedTeachingChoices(profile(), {}, { fallbackVoice: 'Aoede' }).voice, 'Achernar')
  assert.equal(voiceLabel('Achernar'), 'Achernar (default)')
  assert.equal(voiceLabel('Kore'), 'Kore')
})

test('pausing ignores stored preferences while explicit current controls still work', () => {
  const value = { ...profile({ voice: 'Kore' }), enabled: false }
  assert.deepEqual(displayedTeachingChoices(value, {}, { fallbackTeachingStyle: 'moderate', fallbackVoice: 'Charon' }), { language: 'auto', teachingStyle: 'auto', voice: 'Charon' })
  assert.deepEqual(displayedTeachingChoices(value, { teachingStyle: 'soft', language: 'en' }, {}), { language: 'en', teachingStyle: 'soft', voice: 'Achernar' })
})

test('an unavailable profile uses display fallbacks without manufacturing an account choice', () => {
  const transient = {}
  const defaults = { fallbackTeachingStyle: 'strict' as const }
  assert.deepEqual(displayedTeachingChoices(null, transient, defaults), { language: 'auto', teachingStyle: 'auto', voice: 'Achernar' })
  assert.deepEqual(transient, {})
  assert.equal(Object.hasOwn(defaults, 'teachingStyle'), false)
})

test('the memory summary describes evidence and uncertainty without claiming mastery', () => {
  const html = renderToStaticMarkup(createElement(ClyLearningSummary, { profile: profile() }))
  assert.match(html, /Example first/)
  assert.match(html, /3 specific explanation ratings/)
  assert.match(html, /1 flagged for possible mistakes/)
  assert.match(html, /not a score or proof of mastery/)
  assert.doesNotMatch(html, /student ID|low ability|visual learner|mastered/i)
  const paused = renderToStaticMarkup(createElement(ClyLearningSummary, { profile: { ...profile(), enabled: false } }))
  assert.match(paused, /Personalisation is paused/)
  assert.doesNotMatch(paused, /Current approach:/)
})

test('explanation feedback is optional and collapsed, separate from ordinary thumbs', () => {
  const html = renderToStaticMarkup(createElement(ClyExplanationFeedback, { enabled: true, disabled: false, onSave: async () => true }))
  assert.match(html, /Explanation feedback/)
  assert.match(html, /aria-expanded="false"/)
  assert.doesNotMatch(html, /<select|<form|This reply helped/)
  const recorded = renderToStaticMarkup(createElement(ClyExplanationFeedback, { feedback: { approach: 'example_first', outcome: 'helpful' }, enabled: false, disabled: false, onSave: async () => true }))
  assert.match(recorded, /Edit explanation feedback/)
})

test('Personalise offers the default plus Charon and Kore only, even if the host lists more voices', () => {
  assert.deepEqual(offeredVoices(['Charon', 'Puck', 'Kore', 'Aoede', 'Achernar']), { voices: ['Charon', 'Kore', 'Achernar'], defaultVoice: 'Achernar' })
  assert.deepEqual(offeredVoices(['Achernar', 'Charon', 'Kore']), { voices: ['Achernar', 'Charon', 'Kore'], defaultVoice: 'Achernar' })
  assert.deepEqual(offeredVoices(['Puck']), { voices: ['Achernar', 'Charon', 'Kore'], defaultVoice: 'Achernar' })
  assert.equal(offeredVoices(undefined, 'Kore').defaultVoice, 'Kore')
  assert.equal(offeredVoices(undefined, 'Puck').defaultVoice, 'Achernar')
})
