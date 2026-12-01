import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { attachLiveSession } from '../server/live.mjs'
import { buildDashboardOverview, buildDashboardInstruction, dashboardProgressForTool } from '../server/dashboard.mjs'

class Socket extends EventEmitter {
  constructor(state = 1) { super(); this.readyState = state; this.bufferedAmount = 0; this.sent = [] }
  send(raw) { this.sent.push(JSON.parse(raw)) }
  open() { this.readyState = 1; this.emit('open') }
  receive(value) { this.emit('message', Buffer.from(JSON.stringify(value)), false) }
  close(code = 1000) { if (this.readyState === 3) return; this.readyState = 3; this.emit('close', code) }
  terminate() { this.close(1006) }
}
const tick = () => new Promise(resolve => setImmediate(resolve))

test('Live progress tool retains labelled website facts and safe last-doubt metadata without reading or writing another scope', async () => {
  const tutorProgress = { totalQuestions: 2, discussed: 1, understood: 0, needsReview: 1, doubtsAsked: 2, items: [], summary: 'Tutor activity only.' }
  const siteProgress = { status: 'included', asOf: new Date().toISOString(), coverage: 'partial', scopeLabel: 'Recorded mock attempts', mocksCompleted: 3, latestMock: { label: 'Mock 3', score: 61, maxScore: 198 } }
  const overview = buildDashboardOverview({ profile: { displayName: 'Aditi' }, tutorProgress, siteProgress,
    lastDoubt: { topic: 'Algebra', label: 'Question 16', lastActivityAt: new Date().toISOString(), status: 'needs_review', interrupted: true,
      resume: { kind: 'site', request: { domain: 'CAT', mockId: 'private-navigation-locator', questionNumber: 16 } } } })
  const client = new Socket(); const upstream = new Socket(0)
  let reads = 0; let writes = 0
  const session = attachLiveSession(client, {
    apiKey: 'test-placeholder', model: 'gemini-3.8-live', voice: 'Charon',
    systemInstruction: buildDashboardInstruction(overview, { voice: true }),
    getProgress: () => { reads++; return { ...dashboardProgressForTool(overview), secret: 'must-not-leak' } },
    onTranscript: () => { writes++; return { id: 'message' } }, onDone: () => {}, upstreamFactory: () => upstream,
  })
  try {
    upstream.open(); upstream.receive({ setupComplete: {} }); await tick()
    assert.equal(upstream.sent.filter(item => item.clientContent).length, 0)
    upstream.receive({ toolCall: { functionCalls: [{ id: 'progress', name: 'get_progress_summary', args: {} }] } }); await tick()
    const returned = upstream.sent.find(item => item.toolResponse).toolResponse.functionResponses[0].response.progress
    assert.equal(returned.scope, 'dashboard')
    assert.deepEqual(returned.siteProgress, siteProgress)
    assert.equal(returned.discussed, 1)
    assert.equal(returned.lastDoubt.interrupted, true)
    assert.equal(returned.lastDoubt.resume, undefined)
    assert.doesNotMatch(JSON.stringify(returned), /private-navigation-locator|must-not-leak/)
    assert.match(returned.summary, /partial Clymber snapshot/)
    assert.equal(reads, 1); assert.equal(writes, 0)
    upstream.receive({ toolCall: { functionCalls: [{ id: 'other-user', name: 'get_progress_summary', args: { userId: 'another' } }] } }); await tick()
    assert.equal(reads, 1)
    assert.match(upstream.sent.at(-1).toolResponse.functionResponses[0].response.error, /no arguments/)
  } finally { await session.close() }
})

test('dashboard model context bounds individual tutor records while preserving all aggregate totals', () => {
  const items = Array.from({ length: 1000 }, (_, i) => ({ questionId: `question-${i}`, topic: 'Algebra', status: 'in_progress', doubtsAsked: 1, lastActivityAt: new Date().toISOString() }))
  const overview = buildDashboardOverview({ profile: { displayName: 'Aditi' }, tutorProgress: { totalQuestions: 1000, discussed: 1000, understood: 0, needsReview: 0, doubtsAsked: 1000, items, summary: 'Tutor history.' }, lastDoubt: null })
  const facts = dashboardProgressForTool(overview)
  assert.equal(facts.items.length, 100)
  assert.equal(facts.discussed, 1000)
  assert.ok(buildDashboardInstruction(overview, { voice: true }).length < 65536)
  assert.equal(overview.tutorProgress.items.length, 1000)
})
