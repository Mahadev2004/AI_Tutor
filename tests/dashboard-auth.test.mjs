import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { signSiteToken, verifySiteToken, validateSitePayload, normalizeQuestion } from '../server/auth.mjs'
import { normalizeSiteProgress, normalizeResumeRequest, buildDashboardOverview, buildDashboardInstruction, dashboardProgressForTool } from '../server/dashboard.mjs'
import { buildDashboardTextRequest, generateText } from '../server/provider.mjs'

const secret = 'test-only-dashboard-signing-secret-32-characters'
const now = Math.floor(Date.now() / 1000)
const snapshot = (extra = {}) => ({ status: 'included', asOf: new Date(now * 1000).toISOString(), coverage: 'whole_site', scopeLabel: 'All recorded Clymber activity', questionsAttempted: 0, ...extra })
const claims = (extra = {}) => ({ sub: 'learner', name: 'Learner', iat: now, exp: now + 60, nonce: randomBytes(24).toString('base64url'), context: 'dashboard', questions: [], dashboard: { siteProgress: snapshot() }, ...extra })
const progress = { totalQuestions: 15, discussed: 2, understood: 1, needsReview: 1, doubtsAsked: 3, items: [], summary: 'Tutor activity only.' }

test('a signed dashboard session has an explicit capability and no invented question', () => {
  const encoded = signSiteToken(claims(), secret, { now })
  const parsed = verifySiteToken(encoded, secret, { now })
  assert.equal(parsed.context, 'dashboard')
  assert.deepEqual(parsed.questions, [])
  assert.equal(parsed.dashboard.siteProgress.questionsAttempted, 0)
  assert.equal(parsed.dashboard.voiceAvailable, false)
  assert.equal(verifySiteToken(encoded, 'another-strong-secret-that-is-not-the-signer', { now }), null)
  for (const changed of [
    { questions: [{ id: 'fake-dashboard-question', topic: 'Dashboard', stem: 'Overview' }] },
    { context: 'question' }, { context: 'all' }, { context: undefined },
    { dashboard: { siteProgress: snapshot(), voiceAvailable: 'true' } },
    { dashboard: { siteProgress: snapshot(), userId: 'another-learner' } },
    { dashboard: { siteProgress: snapshot(), questions: ['q1'] } },
  ]) assert.throws(() => validateSitePayload(claims(changed), { now }))
})

test('site snapshots distinguish missing, real zero and partial metrics, and reject stale or impossible facts', () => {
  assert.deepEqual(normalizeSiteProgress(undefined), { status: 'not_configured' })
  assert.deepEqual(normalizeSiteProgress({ status: 'not_configured' }), { status: 'not_configured' })
  const zero = normalizeSiteProgress(snapshot(), { now })
  assert.equal(zero.questionsAttempted, 0)
  assert.equal(zero.mocksCompleted, undefined)
  const partial = normalizeSiteProgress(snapshot({ coverage: 'partial', scopeLabel: 'QA practice this month', questionsAttempted: 12, questionsCorrect: 8, latestMock: { label: 'Mock 3', score: -2, maxScore: 198 } }), { now })
  assert.equal(partial.coverage, 'partial'); assert.equal(partial.latestMock.score, -2)
  for (const update of [
    { asOf: new Date((now - 901) * 1000).toISOString() }, { asOf: new Date((now + 6) * 1000).toISOString() },
    { asOf: 'yesterday' }, { coverage: 'unknown' }, { scopeLabel: '' }, { questionsAttempted: -1 },
    { questionsAttempted: 2.5 }, { questionsAttempted: 1e12 }, { questionsAttempted: '7' },
    { questionsCorrect: 1 }, { masteryPercent: 100 }, { focusTopics: Array(9).fill('Algebra') },
    { latestMock: { label: 'Mock', score: 4, maxScore: 3 } },
    { latestMock: { label: 'Mock', score: 0, maxScore: 0 } },
  ]) assert.throws(() => normalizeSiteProgress(snapshot(update), { now }))
  assert.throws(() => normalizeSiteProgress({ status: 'not_configured', questionsAttempted: 0 }, { now }))
  assert.throws(() => normalizeSiteProgress({ status: 'included', asOf: snapshot().asOf, coverage: 'whole_site', scopeLabel: 'All' }, { now }))
})

test('signed question references retain only a supported reauthorization locator even in hint mode', () => {
  const request = { domain: 'QA', track: ' cat ', topicSlug: 'linear-equations', questionIndex: 4 }
  const q = normalizeQuestion({ id: 'site-question', topic: 'Algebra', stem: 'Find x.', mode: 'hint', answer: 'HIDDEN', resumeRequest: request })
  assert.deepEqual(q.resumeRequest, request)
  assert.equal(q.answer, undefined)
  assert.deepEqual(normalizeResumeRequest({ domain: 'CAT', mockId: 'mock-1', questionNumber: 16 }), { domain: 'CAT', mockId: 'mock-1', questionNumber: 16 })
  for (const bad of [
    { ...request, url: 'https://other.example/' }, { ...request, questionIndex: -1 }, { ...request, questionIndex: 1.5 },
    { ...request, topicSlug: 'x\nsecret' }, { domain: 'CAT', mockId: 'm', questionNumber: 101 },
    { domain: 'URL', url: '/answers' }, { domain: 'QA', track: 'a', topicSlug: 'b', questionIndex: 1, userId: 'another' },
  ]) assert.throws(() => normalizeResumeRequest(bad))
})

test('deterministic dashboard overview labels each source without inferring mastery or completing missing data', () => {
  const initial = buildDashboardOverview({ profile: { displayName: 'Aditi' }, tutorProgress: progress, lastDoubt: null })
  assert.equal(initial.greeting, 'Hi Aditi.')
  assert.equal(initial.source, 'tutor_only')
  assert.match(initial.summary, /overall Clymber progress is not connected/)
  assert.match(initial.summary, /discussed 2 questions/)
  assert.doesNotMatch(initial.summary, /0 questions attempted|accuracy|mastered/)
  const actualZero = buildDashboardOverview({ profile: { displayName: 'Aditi' }, tutorProgress: progress, lastDoubt: null, siteProgress: snapshot() })
  assert.equal(actualZero.source, 'site_and_tutor')
  assert.match(actualZero.summary, /0 questions attempted/)
  assert.doesNotMatch(actualZero.summary, /0 mocks/)
  const partial = buildDashboardOverview({ profile: { displayName: 'Aditi' }, tutorProgress: progress, lastDoubt: null, siteProgress: snapshot({ coverage: 'partial', scopeLabel: 'Submitted QA practice', questionsAttempted: 10, questionsCorrect: 7 }) })
  assert.match(partial.summary, /partial Clymber snapshot \(Submitted QA practice/)
  assert.equal(partial.siteProgress.studyMinutes, undefined)
})

test('dashboard provider policy and Live facts preserve site coverage without exposing a resume locator as question evidence', async () => {
  const overview = buildDashboardOverview({ profile: { displayName: 'Aditi' }, tutorProgress: progress, siteProgress: snapshot({ questionsAttempted: 30 }),
    lastDoubt: { topic: 'Algebra', label: 'Question 16', lastActivityAt: new Date(now * 1000).toISOString(), status: 'needs_review', interrupted: true, resume: { kind: 'site', request: { domain: 'CAT', mockId: 'private-mock-locator', questionNumber: 16 } } } })
  const voice = buildDashboardInstruction(overview, { voice: true })
  assert.match(voice, /Do not repeat the dashboard greeting or summary on connection/)
  assert.match(voice, /must reauthorize/)
  assert.match(voice, /"questionsAttempted":30/)
  assert.doesNotMatch(voice, /private-mock-locator/)
  assert.equal(dashboardProgressForTool(overview).siteProgress.coverage, 'whole_site')
  assert.equal(dashboardProgressForTool(overview).lastDoubt.resume, undefined)
  const request = buildDashboardTextRequest(overview, 'What should I do next?', [], { language: 'hi' })
  assert.match(request.systemInstruction.parts[0].text, /Hindi\/Hinglish/)
  assert.deepEqual(request.contents, [{ role: 'user', parts: [{ text: 'What should I do next?' }] }])
  let received
  const answer = await generateText({ provider: 'gemini', apiKey: 'fake-test-key-not-real', textModel: 'test-model', textTimeoutMs: 1000 }, { dashboard: overview, message: 'Next step?', history: [] }, {
    fetchImpl: async (_url, options) => { received = JSON.parse(options.body); return new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ answer: 'Choose one focus topic.' }) }] } }] }), { status: 200 }) },
  })
  assert.equal(answer, 'Choose one focus topic.')
  assert.match(received.systemInstruction.parts[0].text, /dashboard/)
})
