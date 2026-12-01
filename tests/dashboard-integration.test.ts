import assert from 'node:assert/strict'
import test from 'node:test'
import { createHmac } from 'node:crypto'
import { normalizeQuestion, verifySiteToken } from '../server/auth.mjs'
import { checkedSiteProgress, createClyDashboardBridgeHandler, type ClyDashboardBridgeDependencies, type ClySiteProgress } from '../integration/nextjs/dashboard-bridge.ts'
import { createClyBridgeResolver, type ClyQuestionRequest, type ClyResolvedQuestion } from '../integration/nextjs/question-bridge.ts'

const now = Date.parse('2026-12-01T10:00:00.000Z')
const origin = 'https://clymber.in'
const secret = 'dashboard-test-signing-secret-at-least-32-characters'
const user = { id: 'verified-learner', displayName: 'Aditi', email: 'not-for-the-token@example.invalid' }
const snapshot = (changes: Record<string, unknown> = {}) => ({
  status: 'included', asOf: new Date(now).toISOString(), coverage: 'whole_site', scopeLabel: 'Clymber learning activity',
  questionsAttempted: 120, questionsCorrect: 83, mocksCompleted: 3, ...changes,
})
function dependencies(changes: Partial<ClyDashboardBridgeDependencies<typeof user>> = {}): ClyDashboardBridgeDependencies<typeof user> {
  return {
    getCurrentUser: async () => user,
    getAvailability: async () => ({ available: true, voiceAvailable: true }),
    origin: () => origin, secret: () => secret, now: () => now,
    nonce: () => 'dashboard-test-nonce-12345678', ...changes,
  }
}
function request(body: unknown = {}, requestOrigin = origin) {
  return new Request(`${origin}/api/cly-dashboard-bridge`, { method: 'POST', headers: { origin: requestOrigin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
}
function readToken(token: string) {
  const [prefix, encoded, signature] = token.split('.')
  assert.equal(prefix, 'cly-site-v1')
  assert.equal(signature, createHmac('sha256', secret).update(`${prefix}.${encoded}`).digest('base64url'))
  const payload = JSON.parse(Buffer.from(encoded!, 'base64url').toString('utf8'))
  assert.deepEqual(verifySiteToken(token, secret, { now: now / 1000 }), payload)
  return payload
}

test('dashboard signs only authenticated current progress after global availability', async () => {
  const order: string[] = []
  const handler = createClyDashboardBridgeHandler(dependencies({
    getCurrentUser: async () => { order.push('auth'); return user },
    getAvailability: async actual => { order.push('availability'); assert.equal(actual, user); return { available: true, voiceAvailable: true } },
    resolveSiteProgress: async query => {
      order.push('progress'); assert.deepEqual(query, { userId: user.id }); assert.equal(Object.isFrozen(query), true)
      return snapshot() as ClySiteProgress
    },
  }))
  const response = await handler(request())
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const body = await response.json()
  const payload = readToken(body.token)
  assert.deepEqual(order, ['auth', 'availability', 'progress'])
  assert.deepEqual(payload.dashboard, { siteProgress: snapshot(), voiceAvailable: true })
  assert.equal(payload.context, 'dashboard')
  assert.deepEqual(payload.questions, [])
  assert.equal(payload.sub, user.id)
  assert.equal(payload.exp - payload.iat, 60)
  assert.equal(body.voiceAvailable, true)
  assert.doesNotMatch(JSON.stringify(payload), /email|example.invalid|answer|solution/)
})

test('missing whole-site source is explicit and does not invent zero progress', async () => {
  const response = await createClyDashboardBridgeHandler(dependencies())(request())
  const payload = readToken((await response.json()).token)
  assert.deepEqual(payload.dashboard.siteProgress, { status: 'not_configured' })
  assert.deepEqual(payload.questions, [])
  assert.equal(payload.dashboard.siteProgress.questionsAttempted, undefined)
})

test('global voice permission is signed, including an explicit denial', async () => {
  const response = await createClyDashboardBridgeHandler(dependencies({
    getAvailability: async () => ({ available: true, voiceAvailable: false }),
  }))(request())
  const body = await response.json()
  assert.equal(body.voiceAvailable, false)
  assert.equal(readToken(body.token).dashboard.voiceAvailable, false)
})

test('browser cannot submit identity, progress, context or a resume question on the dashboard route', async () => {
  let reads = 0
  const handler = createClyDashboardBridgeHandler(dependencies({ getAvailability: async () => { reads++; return { available: true, voiceAvailable: true } } }))
  for (const body of [{ userId: 'another-learner' }, { siteProgress: snapshot() }, { context: 'question' }, { questions: [{ id: 'q1' }] }, null, [], 'open']) {
    const response = await handler(request(body))
    assert.equal(response.status, 400)
    assert.equal((await response.json()).code, 'INVALID_DASHBOARD_INTENT')
  }
  assert.equal((await handler(request({ padding: 'x'.repeat(300) }))).status, 413)
  assert.equal(reads, 0)
})

test('origin, login and availability checks stop unauthorized dashboard source reads', async () => {
  let reads = 0
  const source = async () => { reads++; return snapshot() as ClySiteProgress }
  const crossOrigin = createClyDashboardBridgeHandler(dependencies({ getCurrentUser: async () => { throw new Error('Auth must not run') }, resolveSiteProgress: source }))
  assert.equal((await crossOrigin(request({}, 'https://other.example'))).status, 403)
  const signedOut = createClyDashboardBridgeHandler(dependencies({ getCurrentUser: async () => null, resolveSiteProgress: source }))
  assert.equal((await signedOut(request())).status, 401)
  const disabled = createClyDashboardBridgeHandler(dependencies({ getAvailability: async () => ({ available: false, voiceAvailable: true }), resolveSiteProgress: source }))
  assert.equal((await disabled(request())).status, 403)
  assert.equal(reads, 0)
})

test('a connected source failure is visible and cannot fall back to old or tutor-only facts', async () => {
  let calls = 0
  const handler = createClyDashboardBridgeHandler(dependencies({ resolveSiteProgress: async () => {
    calls++
    if (calls === 1) return snapshot() as ClySiteProgress
    throw new Error('private-database-password and student record')
  } }))
  assert.equal((await handler(request())).status, 200)
  const failed = await handler(request())
  assert.equal(failed.status, 503)
  const body = await failed.json()
  assert.equal(body.code, 'SITE_PROGRESS_UNAVAILABLE')
  assert.equal(body.token, undefined)
  assert.doesNotMatch(JSON.stringify(body), /password|student record|questionsAttempted/)
})

test('every dashboard opening reloads the authenticated source and keeps partial coverage explicit', async () => {
  let questionsAttempted = 12
  const handler = createClyDashboardBridgeHandler(dependencies({ resolveSiteProgress: async () => snapshot({ coverage: 'partial', scopeLabel: 'Completed QA practice', questionsAttempted, questionsCorrect: 8 }) as ClySiteProgress }))
  const first = readToken((await (await handler(request())).json()).token)
  questionsAttempted = 14
  const second = readToken((await (await handler(request())).json()).token)
  assert.equal(first.dashboard.siteProgress.questionsAttempted, 12)
  assert.equal(second.dashboard.siteProgress.questionsAttempted, 14)
  assert.equal(second.dashboard.siteProgress.coverage, 'partial')
})

test('snapshot freshness, numerical bounds and unknown data fail closed', () => {
  const seconds = now / 1000
  assert.equal(checkedSiteProgress(snapshot({ asOf: new Date(now - 900_000).toISOString() }), seconds).status, 'included')
  for (const invalid of [
    snapshot({ asOf: new Date(now - 900_001).toISOString() }), snapshot({ asOf: new Date(now + 5_001).toISOString() }),
    snapshot({ asOf: '2026-12-01' }), snapshot({ asOf: 'not-a-date' }), snapshot({ coverage: 'all' }),
    snapshot({ questionsAttempted: -1 }), snapshot({ questionsAttempted: 1.1 }), snapshot({ questionsAttempted: 1_000_000_001 }),
    snapshot({ questionsCorrect: 121 }), snapshot({ studyMinutes: Infinity }), snapshot({ learnerId: 'another-user' }),
    snapshot({ scopeLabel: 'x'.repeat(161) }), snapshot({ focusTopics: Array(9).fill('Rates') }),
    snapshot({ focusTopics: ['x'.repeat(121)] }), snapshot({ latestMock: { label: 'Mock', score: 101, maxScore: 100 } }),
    snapshot({ latestMock: { label: 'Mock', score: 1, maxScore: 0 } }),
    { status: 'included', asOf: new Date(now).toISOString(), coverage: 'whole_site', scopeLabel: 'Clymber', focusTopics: [] },
    { status: 'not_configured', questionsAttempted: 99 },
  ]) assert.throws(() => checkedSiteProgress(invalid, seconds), /invalid or stale/)
  const zero = checkedSiteProgress({ status: 'included', asOf: new Date(now).toISOString(), coverage: 'whole_site', scopeLabel: 'Clymber', questionsAttempted: 0 }, seconds)
  assert.equal(zero.status, 'included')
  assert.equal('questionsCorrect' in zero, false)
})

test('question bridge signs only a normalized resume locator after current question authorization', async () => {
  for (const request of [
    { domain: 'QA', track: 'practice', topicSlug: 'rates', questionIndex: 2 },
    { domain: 'CAT', mockId: 'mock-1', questionNumber: 48 },
  ] satisfies ClyQuestionRequest[]) {
    const source: ClyResolvedQuestion = {
      domain: request.domain, section: 'QA', phase: 'REVIEW', contentUnitId: 'host-question', contentFingerprint: 'v1',
      attemptId: 'attempt-1', topic: 'Rates', mode: 'explain', evidence: { prompt: 'Find the rate.', options: [], canonicalAnswer: '2' },
    }
    let authorized = false
    const resolver = createClyBridgeResolver({
      authorize: async (actual: typeof user, locator: ClyQuestionRequest) => { assert.equal(actual.id, user.id); assert.deepEqual(locator, request); authorized = true },
      resolveQuestion: async () => { assert.equal(authorized, true); return source },
    })
    const question = await resolver(user, { ...request, userId: 'forged', returnUrl: 'https://other.example', answer: '999' } as ClyQuestionRequest)
    assert.deepEqual(question.resumeRequest, request)
    assert.deepEqual(normalizeQuestion(question).resumeRequest, request)
    assert.doesNotMatch(JSON.stringify(question.resumeRequest), /forged|returnUrl|999/)
  }
})
