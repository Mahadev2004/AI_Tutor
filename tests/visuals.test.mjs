import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeVisual, checkVisual, lastGeometryIn, sanitizeVisuals, locateQuote, visualFence, VISUAL_LIMITS, SHOW_VISUAL_DECLARATION, SHOW_VISUAL_KEYS } from '../server/visuals.mjs'
import { attachLiveSession } from '../server/live.mjs'
import { EventEmitter } from 'node:events'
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

test('diagram visuals are checked, and fixable model mistakes are repaired instead of dropped', () => {
  assert.equal(normalizeVisual({ type: 'number_line', min: 0, max: 10, points: [{ value: 3, label: 'x' }], ranges: [{ from: 3, to: 7 }] }, question).ranges[0].to, 7)
  // A mark outside the stated range widens the line.
  assert.equal(normalizeVisual({ type: 'number_line', min: 0, max: 10, points: [{ value: 30 }] }, question).max, 30)
  assert.equal(normalizeVisual({ type: 'number_line', points: [] }, question), null)
  assert.deepEqual(normalizeVisual({ type: 'venn', sets: ['Tea', 'Coffee'], regions: [{ sets: ['coffee', 'Tea'], value: 4 }] }, question).regions, [{ sets: [0, 1], value: '4' }])
  // A region naming an unknown set is skipped; the diagram stays.
  assert.deepEqual(normalizeVisual({ type: 'venn', sets: ['Tea', 'Coffee'], regions: [{ sets: ['Milk'], value: 4 }, { sets: ['Tea'], value: 2 }] }, question).regions, [{ sets: [0], value: '2' }])
  // Real lengths are fitted into the 0-100 sketch box, keeping the shape.
  const fitted = normalizeVisual({ type: 'geometry', points: [{ id: 'A', x: 0, y: 30 }, { id: 'B', x: 80, y: 30 }, { id: 'C', x: 40, y: 0 }], segments: [{ from: 'A', to: 'B', label: '80 cm' }] }, question)
  assert.deepEqual(fitted.points.map(point => [point.x, point.y]), [[10, 65], [90, 65], [50, 35]])
  assert.equal(normalizeVisual({ type: 'geometry', points: [{ id: 'A', x: 5, y: 5 }, { id: 'B', x: 5, y: 5 }] }, question), null)
  assert.equal(normalizeVisual({ type: 'geometry', points: [{ id: 'A', x: 0, y: 0 }, { id: 'B', x: 50, y: 0 }], segments: [{ from: 'A', to: 'Z' }] }, question), null)
  assert.equal(normalizeVisual({ type: 'steps', steps: ['only one'] }, question), null)
  assert.equal(normalizeVisual({ type: 'steps', steps: Array.from({ length: 9 }, (_, i) => `Step ${i}`) }, question).steps.length, 6)
  assert.equal(normalizeVisual({ type: 'bar_chart', bars: [{ label: '<script>', value: 3 }] }, question).bars[0].label, 'script')
  assert.equal(normalizeVisual({ type: 'html', html: '<b>' }, question), null)
  assert.equal(checkVisual({ type: 'html' }, question).reason, 'unknown_type')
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

test('the voice tool takes typed fields and stores accepted visuals in the transcript', async () => {
  // The 11 visual types plus "stored" (the question's stored diagram, server/visual-cache.mjs).
  assert.equal(SHOW_VISUAL_DECLARATION.parameters.properties.type.enum.length, 12)
  assert.ok(SHOW_VISUAL_KEYS.includes('visual') && SHOW_VISUAL_KEYS.includes('segments'))
  class Socket extends EventEmitter { readyState = 1; bufferedAmount = 0; sent = []; send(value) { this.sent.push(JSON.parse(value)) } close() { this.readyState = 3 } terminate() { this.readyState = 3 } }
  const client = new Socket(); const upstream = new Socket(); const saved = []
  const session = attachLiveSession(client, {
    apiKey: 'k', model: 'gemini-3.8-live', voice: 'Charon', systemInstruction: 'x', visualQuestion: question,
    getProgress: () => ({ summary: '', totalQuestions: 0, discussed: 0, understood: 0, needsReview: 0, doubtsAsked: 0, items: [] }),
    onTranscript: record => { saved.push(record); return { id: `m${saved.length}` } }, upstreamFactory: () => upstream,
  })
  upstream.emit('open')
  const provider = async event => { upstream.emit('message', JSON.stringify(event)); await new Promise(done => setTimeout(done, 5)) }
  await provider({ setupComplete: {} })
  await provider({ toolCall: { functionCalls: [
    { id: 'v1', name: 'show_visual', args: { type: 'steps', steps: ['Let d = b − c', 'Solve for a'], caption: 'Plan' } },
    { id: 'v2', name: 'show_visual', args: { visual: JSON.stringify({ type: 'highlight', quote: '2a + 3b' }) } },
    { id: 'v3', name: 'show_visual', args: { type: 'geometry', points: [{ id: 'A', x: 1, y: 1 }] } },
  ] } })
  const responses = upstream.sent.find(event => event.toolResponse).toolResponse.functionResponses
  assert.deepEqual(responses.map(item => Boolean(item.response.displayed)), [true, true, false])
  await provider({ serverContent: { turnComplete: true } })
  const reply = saved.find(record => record.role === 'ASSISTANT')
  assert.equal((reply.text.match(/```cly-visual/g) || []).length, 2)
  await session.close('ended')
})

test('focus steps redraw the last figure with the sides of that step highlighted', () => {
  const triangle = { type: 'geometry', points: [{ id: 'A', x: 40, y: 0 }, { id: 'B', x: 0, y: 30 }, { id: 'C', x: 80, y: 30 }, { id: 'D', x: 40, y: 30 }], segments: [{ from: 'A', to: 'B', label: '50' }, { from: 'A', to: 'C', label: '50' }, { from: 'B', to: 'C', label: '80' }] }
  const answer = [fence(triangle), 'Drop the altitude.', fence({ type: 'focus', segments: ['AD', { from: 'C', to: 'B' }], points: [{ id: 'D' }], note: 'AD splits BC into 40 and 40' }), fence({ type: 'focus', segments: ['XY'] })].join('\n\n')
  const blocks = [...sanitizeVisuals(answer, question).matchAll(/```cly-visual\n(.*)\n```/g)].map(match => JSON.parse(match[1]))
  assert.equal(blocks.length, 2)
  const step = blocks[1]
  assert.equal(step.focus, true)
  assert.equal(step.caption, 'AD splits BC into 40 and 40')
  assert.deepEqual(step.segments.filter(segment => segment.highlight).map(segment => `${segment.from}${segment.to}`), ['BC', 'AD'])
  assert.equal(step.segments.find(segment => segment.from === 'A' && segment.to === 'D').dashed, true)
  assert.deepEqual(step.points.filter(point => point.highlight).map(point => point.id), ['D'])
  // Without any figure there is nothing to focus; a figure from an earlier reply is used.
  assert.equal(sanitizeVisuals(fence({ type: 'focus', segments: ['AB'] }), question), '')
  const earlier = lastGeometryIn(['no figure', sanitizeVisuals(fence(triangle), question)])
  assert.equal(earlier.points.length, 4)
  assert.match(sanitizeVisuals(fence({ type: 'focus', segments: ['AB'] }), question, { previousGeometry: earlier }), /"highlight":true/)
})
