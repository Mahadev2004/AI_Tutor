import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeVisual, sanitizeVisuals, locateQuote, visualFence, VISUAL_LIMITS } from '../server/visuals.mjs'
import { buildLiveSetup } from '../server/live.mjs'
import { buildTutorInstruction } from '../server/policy.mjs'

const question = {
  id: 'q1', topic: 'Linear equations', section: 'QA',
  stem: 'Real numbers a, b and c satisfy a − 6b + 6c = 4 and 6a + 3b − 3c = 50. Evaluate 2a + 3b − 3c.',
  context: 'The court treated defendants who seemed unlike themselves as more culpable.',
  options: [{ label: 'A', text: 'Surplus of 15.0 Billion USD' }, { label: 'B', text: 'Deficit of 10.0 Billion USD' }],
}
const fence = value => '```cly-visual\n' + (typeof value === 'string' ? value : JSON.stringify(value)) + '\n```'

test('a highlight must quote the question, passage or option it points to', () => {
  const stem = normalizeVisual({ type: 'highlight', target: 'question', quote: 'a - 6b + 6c = 4' }, question)
  assert.equal(stem.quote, 'a − 6b + 6c = 4')
  assert.match(stem.before, /satisfy $/)
  assert.equal(normalizeVisual({ type: 'highlight', target: 'passage', quote: 'unlike  themselves' }, question).quote, 'unlike themselves')
  assert.equal(normalizeVisual({ type: 'highlight', target: 'option', option: 'b', quote: 'deficit of 10.0' }, question).option, 'B')
  assert.equal(normalizeVisual({ type: 'highlight', target: 'question', quote: 'x = 99' }, question), null)
  assert.equal(normalizeVisual({ type: 'highlight', target: 'option', option: 'C', quote: 'Surplus' }, question), null)
  assert.ok(locateQuote('Don’t stop', "don't STOP"))
})

test('diagram visuals are validated against fixed limits', () => {
  assert.equal(normalizeVisual({ type: 'number_line', min: 0, max: 10, points: [{ value: 3, label: 'x' }], ranges: [{ from: 3, to: 7 }] }, question).ranges[0].to, 7)
  assert.equal(normalizeVisual({ type: 'number_line', min: 0, max: 10, points: [{ value: 30 }] }, question), null)
  assert.deepEqual(normalizeVisual({ type: 'venn', sets: ['Tea', 'Coffee'], regions: [{ sets: ['Coffee', 'Tea'], value: 4 }] }, question).regions, [{ sets: [0, 1], value: '4' }])
  assert.equal(normalizeVisual({ type: 'venn', sets: ['Tea', 'Coffee'], regions: [{ sets: ['Milk'], value: 4 }] }, question), null)
  assert.equal(normalizeVisual({ type: 'geometry', points: [{ id: 'A', x: 0, y: 0 }, { id: 'B', x: 150, y: 0 }] }, question), null)
  assert.equal(normalizeVisual({ type: 'geometry', points: [{ id: 'A', x: 0, y: 0 }, { id: 'B', x: 50, y: 0 }], segments: [{ from: 'A', to: 'Z' }] }, question), null)
  assert.equal(normalizeVisual({ type: 'steps', steps: ['only one'] }, question), null)
  assert.equal(normalizeVisual({ type: 'bar_chart', bars: [{ label: '<script>', value: 3 }] }, question).bars[0].label, 'script')
  assert.equal(normalizeVisual({ type: 'html', html: '<b>' }, question), null)
})

test('replies keep valid visual blocks and drop invalid, extra or homepage ones', () => {
  const steps = { type: 'steps', steps: ['Let d = b − c', '13a = 104'] }
  const answer = `Start here.\n\n${fence({ type: 'highlight', quote: '2a + 3b − 3c' })}\n\n${fence('{not json')}\n\n${fence(steps)}\n\nDone.`
  const clean = sanitizeVisuals(answer, question)
  assert.equal((clean.match(/```cly-visual/g) || []).length, 2)
  assert.doesNotMatch(clean, /not json/)
  assert.match(clean, /Done\.$/)
  const many = Array.from({ length: 5 }, () => fence(steps)).join('\n')
  assert.equal((sanitizeVisuals(many, question).match(/```cly-visual/g) || []).length, VISUAL_LIMITS.perReply)
  assert.equal(sanitizeVisuals(`Hi ${fence(steps)}`, null), 'Hi')
  assert.equal(sanitizeVisuals('No visuals here.', question), 'No visuals here.')
  assert.equal(visualFence({ type: 'steps' }), '```cly-visual\n{"type":"steps"}\n```')
})

test('voice gets the show_visual tool only for a question, and prompts describe visuals', () => {
  const tools = setup => setup.setup.tools[0].functionDeclarations.map(item => item.name)
  assert.ok(tools(buildLiveSetup({ model: 'gemini-3.8-live', voice: 'Charon', systemInstruction: 'x', visuals: true })).includes('show_visual'))
  assert.ok(!tools(buildLiveSetup({ model: 'gemini-3.8-live', voice: 'Charon', systemInstruction: 'x' })).includes('show_visual'))
  assert.match(buildTutorInstruction(question), /VISUALS:.*fenced block/s)
  assert.match(buildTutorInstruction(question, { voice: true }), /call show_visual/)
})
