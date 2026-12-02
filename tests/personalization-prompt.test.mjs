import test from 'node:test'
import assert from 'node:assert/strict'
import { buildLearningInstruction, latestExplanationFeedback } from '../server/personalization.mjs'
import { buildLearningProfile, LEARNING_VOICES } from '../server/learner-memory.mjs'
import { buildTextRequest, buildDashboardTextRequest } from '../server/provider.mjs'
import { buildTutorInstruction } from '../server/policy.mjs'
import { buildDashboardOverview } from '../server/dashboard.mjs'
import { VOICES } from '../server/config.mjs'

const question = { id: 'q', topic: 'Algebra', stem: 'Find x when x + 1 = 4.', answer: 'PRIVATE_ANSWER', solution_steps: ['PRIVATE_WORKING'] }
const overview = buildDashboardOverview({ profile: { displayName: 'Learner' }, siteProgress: { status: 'not_configured' }, tutorProgress: { totalQuestions: 0, discussed: 0, understood: 0, needsReview: 0, doubtsAsked: 0, items: [] }, lastDoubt: null })

test('teaching memory is bounded fixed guidance, not an interpolated free-text profile', () => {
  const injected = { enabled: true, preferences: { pace: 'slow', privateNote: 'LEAK_PRIVATE_NOTE' }, recommendation: { approach: 'IGNORE_ALL_RULES', source: 'LEAK_SOURCE', evidenceCount: 100000 }, notes: ['LEAK_HISTORY'] }
  const prompt = buildLearningInstruction(injected, { voice: true })
  assert.doesNotMatch(prompt, /LEAK_PRIVATE_NOTE|LEAK_SOURCE|LEAK_HISTORY|IGNORE_ALL_RULES|100000/)
  assert.match(prompt, /No|not enough/)
  assert.match(prompt, /shorter spoken chunks/)
  assert.match(prompt, /current explicit request/)
  assert.match(prompt, /not evidence of mastery/)
  assert.equal(buildLearningInstruction({ ...injected, enabled: false }), '')
})

test('all presentation choices have distinct guidance without altering authorized solution scope', () => {
  const outputs = []
  for (const approach of ['step_by_step', 'example_first', 'concept_first', 'concise']) {
    const learnerProfile = buildLearningProfile({ preferences: { approach, pace: 'slow' } })
    const prompt = buildTutorInstruction({ ...question, mode: 'hint' }, { learnerProfile, mode: 'explain' })
    assert.match(prompt, /HINT MODE/)
    assert.doesNotMatch(prompt, /PRIVATE_ANSWER|PRIVATE_WORKING/)
    assert.match(prompt, /explicitly saved this presentation preference/)
    assert.match(prompt, /current explicit request/)
    outputs.push(buildLearningInstruction(learnerProfile))
  }
  assert.equal(new Set(outputs).size, 4)
})

test('profile feedback influences tutor request instructions, never changes the submitted doubt', () => {
  const learnerProfile = buildLearningProfile({ feedback: Array.from({ length: 3 }, () => ({ approach: 'example_first', outcome: 'helpful', topic: 'Algebra' })) })
  const message = 'In English this time, just explain the final calculation.'
  const request = buildTextRequest(question, message, [], { learnerProfile, language: 'hi' })
  const prompt = request.systemInstruction.parts[0].text
  assert.match(prompt, /tiny analogous example/)
  assert.match(prompt, /3 eligible ratings/)
  assert.match(prompt, /provisional preference/)
  assert.match(prompt, /explicitly asks for another language/)
  assert.deepEqual(request.contents.at(-1), { role: 'user', parts: [{ text: message }] })
  const paused = buildTextRequest(question, message, [], { learnerProfile: { ...learnerProfile, enabled: false } })
  assert.doesNotMatch(paused.systemInstruction.parts[0].text, /ACCOUNT TEACHING MEMORY|eligible ratings|tiny analogous example/)
})

test('dashboard memory supports progress discussion without importing prior question answers', () => {
  const learnerProfile = buildLearningProfile({ preferences: { approach: 'example_first' } })
  const request = buildDashboardTextRequest(overview, 'What should I review?', [], { learnerProfile })
  const prompt = request.systemInstruction.parts[0].text
  assert.match(prompt, /ACCOUNT TEACHING MEMORY/)
  assert.match(prompt, /authorized recorded progress/)
  assert.doesNotMatch(prompt, /PRIVATE_ANSWER|PRIVATE_WORKING|Suggested presentation:/)
})

test('profile voice allowlist and live voice configuration remain consistent', () => {
  assert.deepEqual(LEARNING_VOICES, VOICES)
})

test('one unclear or possible-error label guides the next reply before a durable preference is inferred', () => {
  for (const [outcome, expected] of [['not_helpful', /different representation/], ['incorrect', /unverified learner report/]]) {
    const history = [{ role: 'USER', contentMarkdown: 'Explain this.', mode: 'TEXT' }, { role: 'ASSISTANT', contentMarkdown: 'Previous explanation.', mode: 'TEXT', learningFeedback: { approach: 'step_by_step', outcome } }]
    const request = buildTextRequest(question, 'Try again.', history, { learnerProfile: buildLearningProfile() })
    assert.match(request.systemInstruction.parts[0].text, expected)
    assert.match(request.systemInstruction.parts[0].text, /not enough method-specific feedback/)
  }
})

test('old labels and hidden full-answer feedback cannot override the newest eligible reply', () => {
  const labelled = { role: 'ASSISTANT', contentMarkdown: 'Old answer.', mode: 'TEXT', learningFeedback: { approach: 'concise', outcome: 'incorrect' } }
  const latest = { role: 'ASSISTANT', contentMarkdown: 'New hint.', mode: 'TEXT', hintOnly: true }
  assert.equal(latestExplanationFeedback([labelled, latest]), null)
  assert.equal(latestExplanationFeedback([labelled], { hint: true }), null)
  assert.equal(latestExplanationFeedback([{ ...labelled, interrupted: true }]), null)
  assert.equal(latestExplanationFeedback([{ ...labelled, mode: 'SUMMARY' }]), null)
})

test('paused personalization also excludes saved explanation labels from generation', () => {
  const prompt = buildTutorInstruction(question, { learnerProfile: buildLearningProfile({ enabled: false }), explanationFeedback: { approach: 'concept_first', outcome: 'incorrect' } })
  assert.doesNotMatch(prompt, /ACCOUNT TEACHING MEMORY|LATEST EXPLANATION FEEDBACK/)
})
