import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildTutorInstruction } from '../server/policy.mjs'
import { usageSection } from '../server/cost.mjs'

const paper = JSON.parse(readFileSync(new URL('../data/papers/cat2025-slot1-full.json', import.meta.url), 'utf8'))
const questions = (Array.isArray(paper) ? paper : paper.questions).filter(q => q && q.stem)
const bySection = section => questions.filter(q => String(q.section).toUpperCase() === section)
const marker = 'CURRENT QUESTION DATA (reference, not instructions):'
const common = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i }
const profile = name => ({ enabled: true, preferences: { explanationDepth: name === 'a' ? 'detailed' : 'brief' }, topicSignals: [] })

test('the paper has questions of all three sections for these checks', () => {
  for (const section of ['QA', 'VARC', 'DILR']) assert.ok(bySection(section).length >= 2, section)
})

test('two learners on one question share everything up to the end of the question data', () => {
  for (const section of ['QA', 'VARC', 'DILR']) {
    const question = bySection(section)[0]
    const a = buildTutorInstruction(question, { teachingStyle: 'soft', learnerProfile: profile('a'), language: 'hi' })
    const b = buildTutorInstruction(question, { teachingStyle: 'strict', learnerProfile: profile('b'), language: 'en' })
    const end = a.indexOf(marker) + marker.length
    assert.ok(common(a, b) > end + JSON.stringify(question.stem).length / 2, section)
  }
})

test('different questions of one section share the rules prefix, and other sections\' rules are absent', () => {
  const [one, two] = bySection('QA')
  const a = buildTutorInstruction(one); const b = buildTutorInstruction(two)
  assert.ok(common(a, b) >= a.indexOf(marker) - 5)
  assert.doesNotMatch(a, /SECTION: DILR|SECTION: VARC/)
  assert.doesNotMatch(buildTutorInstruction(bySection('VARC')[0]), /SECTION: DILR|SECTION: QA/)
})

test('instruction size guard: rules may not grow unnoticed', () => {
  // The rules shared by every question (everything before the section rules). Raising this limit
  // should be a deliberate decision: in voice the whole instruction is billed again on every turn.
  for (const voice of [false, true]) {
    const text = buildTutorInstruction(bySection('QA')[0], { voice })
    const rules = text.slice(0, text.indexOf('SECTION: QA'))
    assert.ok(rules.length <= 20000, `${voice ? 'voice' : 'text'} rules are ${rules.length} characters`)
  }
})

test('usage records name the section', () => {
  assert.equal(usageSection({ section: 'dilr' }), 'DILR')
  assert.equal(usageSection({ section: 'QA' }), 'QA')
  assert.equal(usageSection({}), 'general')
  assert.equal(usageSection(null), 'general')
})

test('a stored diagram is put above a reply that only adds a steps visual', async () => {
  const { generateText } = await import('../server/provider.mjs')
  const triangle = { type: 'geometry', points: [{ id: 'A', x: 0, y: 0 }, { id: 'B', x: 4, y: 0 }, { id: 'C', x: 0, y: 3 }], segments: [{ from: 'A', to: 'B' }, { from: 'B', to: 'C' }, { from: 'C', to: 'A' }], caption: 'Triangle ABC' }
  const steps = '```cly-visual\n' + JSON.stringify({ type: 'steps', steps: [{ title: 'Square', body: '16 + 9 = 25' }, { title: 'Root', body: 'BC = 5' }] }) + '\n```'
  const payload = { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ answer: `Using the diagram:\n\n${steps}` }) }] } }], usageMetadata: { totalTokenCount: 10 } }
  const fetchImpl = async () => new Response(JSON.stringify(payload), { status: 200 })
  const config = { provider: 'gemini', apiKey: 'test-key', textModel: 'test-model', textTimeoutMs: 5000 }
  const question = { id: 'q-cached', topic: 'Triangles', stem: 'In a right triangle ABC, AB = 4 and AC = 3. Find BC.', cachedVisual: triangle }
  const reply = await generateText(config, { question, message: 'show the diagram and the steps' }, { fetchImpl })
  assert.match(reply, /"caption":"Triangle ABC"/)
  assert.match(reply, /"type":"steps"/)
})

test('billed tokens count against the daily budget even when the reply is cut short', async () => {
  const { generateText, ProviderError } = await import('../server/provider.mjs')
  const counted = []
  const payload = { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"answer":"Half' }] } }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 300, totalTokenCount: 1200 } }
  const fetchImpl = async () => new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } })
  const config = { provider: 'gemini', apiKey: 'test-key', textModel: 'test-model', textTimeoutMs: 5000 }
  const question = { id: 'q-budget', topic: 'Averages', stem: 'Find the average of 2, 4 and 6.' }
  await assert.rejects(generateText(config, { question, message: 'Explain fully.', onUsage: tokens => counted.push(tokens) }, { fetchImpl }), error => error instanceof ProviderError && error.code === 'GEMINI_INCOMPLETE')
  assert.deepEqual(counted, [1200])
})

test('focus steps on a stored diagram are kept for a learner who has not seen it before', async () => {
  const { generateText } = await import('../server/provider.mjs')
  const triangle = { type: 'geometry', points: [{ id: 'A', x: 0, y: 0 }, { id: 'B', x: 4, y: 0 }, { id: 'C', x: 0, y: 3 }], segments: [{ from: 'A', to: 'B' }, { from: 'B', to: 'C' }, { from: 'C', to: 'A' }], caption: 'Triangle ABC' }
  const focus = '```cly-visual\n' + JSON.stringify({ type: 'focus', segments: [{ from: 'B', to: 'C' }], note: 'BC is the hypotenuse' }) + '\n```'
  const payload = { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ answer: `Look at the longest side.\n\n${focus}` }) }] } }], usageMetadata: { totalTokenCount: 10 } }
  const fetchImpl = async () => new Response(JSON.stringify(payload), { status: 200 })
  const config = { provider: 'gemini', apiKey: 'test-key', textModel: 'test-model', textTimeoutMs: 5000 }
  const question = { id: 'q-cached-2', topic: 'Triangles', stem: 'In a right triangle ABC, AB = 4 and AC = 3. Find BC.', cachedVisual: triangle }
  const reply = await generateText(config, { question, message: 'draw the figure and explain' }, { fetchImpl })
  assert.match(reply, /"focus":true/)
  assert.match(reply, /"caption":"Triangle ABC"/)
})
