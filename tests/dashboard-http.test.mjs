import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import WebSocket from 'ws'
import { createApp } from '../server/app.mjs'
import { createStore } from '../server/store.mjs'
import { loadConfig } from '../server/config.mjs'
import { signSiteToken } from '../server/auth.mjs'
import { ProviderError } from '../server/provider.mjs'

const secret = 'test-only-dashboard-http-signing-secret-32-characters'
const siteEnv = { CLY_MODE: 'site', CLY_SITE_SECRET: secret, CLY_PUBLIC_ORIGIN: 'https://clymber.example' }
const question = { id: 'site-q1', topic: 'Linear equations', stem: 'PRIVATE QUESTION BODY', answer: 'PRIVATE ANSWER', resumeRequest: { domain: 'CAT', mockId: 'mock-1', questionNumber: 16 } }
const turnId = () => randomBytes(12).toString('hex')

async function fixture(t, { env = {}, ...options } = {}) {
  const store = createStore(':memory:')
  const config = loadConfig({ CLY_PROVIDER: 'mock', ...(env.CLY_MODE === 'site' ? { CLY_PROVIDER: 'gemini', GEMINI_API_KEY: 'fake-test-key-not-real' } : {}), ...env })
  const app = createApp({ config, store, textProvider: async () => 'A useful next step.', ...options })
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening')
  const base = `http://127.0.0.1:${app.server.address().port}`
  t.after(async () => { await app.close(); store.close() })
  async function request(path, { cookie, body, origin = config.publicOrigin } = {}) {
    const response = await fetch(`${base}/api/cly${path}`, { method: body === undefined ? 'GET' : 'POST',
      headers: { ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  async function login(profileId = 'learner-a', cookie) {
    const r = await request('/demo/login', { cookie, body: { profileId } }); assert.equal(r.status, 200); return r.cookie
  }
  async function site({ user = 'site-user', cookie, questions, dashboard = { siteProgress: { status: 'not_configured' } } } = {}) {
    const now = Math.floor(Date.now() / 1000)
    const token = signSiteToken({ sub: user, name: 'Aditi', iat: now, exp: now + 60, nonce: randomBytes(24).toString('base64url'),
      ...(questions ? { questions } : { context: 'dashboard', questions: [], dashboard }) }, secret)
    const r = await request('/site/session', { cookie, body: { token } }); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.cookie
  }
  async function dashboard(cookie, body = {}) {
    const r = await request('/dashboard/conversations', { cookie, body }); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data
  }
  return { ...app, base, request, login, site, dashboard }
}

test('opening dashboard is deterministic and silent, and summary or planning never creates a question or learner doubt', async t => {
  let calls = 0
  const f = await fixture(t, { textProvider: async (_config, input) => { calls++; assert.equal(input.dashboard.kind, 'dashboard'); return 'Pick one topic to review.' } })
  const cookie = await f.login()
  const before = f.store.getProgress('learner-a')
  const overview = await f.request('/dashboard', { cookie })
  assert.equal(overview.status, 200)
  assert.equal(overview.data.overview.source, 'tutor_only')
  assert.equal(overview.data.overview.lastDoubt, null)
  assert.equal(overview.data.overview.tutorProgress.doubtsAsked, 0)
  const opened = await f.dashboard(cookie)
  assert.deepEqual(opened.conversation, { id: opened.conversation.id, kind: 'dashboard', questionId: null })
  assert.deepEqual(opened.messages, [])
  assert.equal(opened.retryableMessageId, null)
  assert.deepEqual((await f.request('/dashboard/conversations', { cookie })).data.conversations, [])
  assert.deepEqual((await f.request('/dashboard/usage', { cookie })).data.usage,
    { scope: 'dashboard', questionId: null, conversations: 0, learnerMessages: 0, tutorMessages: 0, textReplies: 0, voiceReplies: 0 })
  const path = `/dashboard/conversations/${opened.conversation.id}/turns`
  const summary = await f.request(path, { cookie, body: { message: 'Summarize my progress.', intent: 'summary', clientTurnId: 'summary' } })
  assert.equal(summary.status, 200)
  assert.equal(summary.data.messages.at(-1).mode, 'SUMMARY')
  assert.equal(summary.data.retryableMessageId, null)
  assert.equal(calls, 0)
  const ask = await f.request(path, { cookie, body: { message: 'Help me choose a next step.', clientTurnId: 'plan' } })
  assert.equal(ask.status, 200)
  assert.equal(calls, 1)
  assert.deepEqual(f.store.getProgress('learner-a'), before)
  assert.equal((await f.request('/dashboard', { cookie })).data.overview.lastDoubt, null)
  assert.deepEqual((await f.request('/dashboard/usage', { cookie })).data.usage,
    { scope: 'dashboard', questionId: null, conversations: 1, learnerMessages: 2, tutorMessages: 2, textReplies: 1, voiceReplies: 0 })
  assert.equal((await f.request('/dashboard/conversations', { cookie })).data.conversations[0].questionId, null)
})

test('site dashboard is an isolated signed capability with authoritative partial facts and no question bodies', async t => {
  const f = await fixture(t, { env: siteEnv })
  assert.equal((await f.request('/dashboard')).status, 401)
  let cookie = await f.site({ questions: [question] })
  assert.equal((await f.request('/dashboard', { cookie })).status, 403)
  const original = await f.request('/conversations', { cookie, body: { questionId: question.id } })
  const id = original.data.conversation.id
  f.store.commitTurn('site-user', id, 'private-doubt', { userText: 'PRIVATE LEARNER DOUBT', assistantText: 'PRIVATE EXPLANATION' })
  const siteProgress = { status: 'included', asOf: new Date(Math.floor(Date.now() / 1000) * 1000).toISOString(), coverage: 'partial', scopeLabel: 'Submitted QA practice', questionsAttempted: 20, questionsCorrect: 12 }
  cookie = await f.site({ cookie, dashboard: { siteProgress, voiceAvailable: false } })
  const result = await f.request('/dashboard', { cookie })
  assert.deepEqual(result.data.overview.siteProgress, siteProgress)
  assert.equal(result.data.overview.siteProgress.mocksCompleted, undefined)
  assert.equal(result.data.overview.lastDoubt.label, 'Question 16')
  assert.deepEqual(result.data.overview.lastDoubt.resume, { kind: 'site', request: question.resumeRequest })
  assert.doesNotMatch(JSON.stringify(result.data), /PRIVATE|conversationId|contentMarkdown/)
  assert.equal((await f.request(`/conversations/${id}`, { cookie })).status, 403)
  assert.equal((await f.request('/conversations', { cookie, body: { questionId: question.id, resumeLastDoubt: true } })).status, 403)
  for (const path of ['/dashboard?userId=another', '/dashboard/usage?questionId=site-q1', '/dashboard/conversations?questionId=site-q1']) assert.equal((await f.request(path, { cookie })).status, 400)
  for (const body of [{ userId: 'another' }, { siteProgress }, { questionId: question.id }]) assert.equal((await f.request('/dashboard/conversations', { cookie, body })).status, 400)
  const chat = await f.dashboard(cookie)
  const b = await f.site({ user: 'another' })
  assert.equal((await f.request('/dashboard', { cookie: b })).data.overview.lastDoubt, null)
  assert.equal((await f.request(`/dashboard/conversations/${chat.conversation.id}`, { cookie: b })).status, 404)
  assert.deepEqual((await f.request('/dashboard/conversations', { cookie: b })).data.conversations, [])
  assert.equal((await f.request('/dashboard/usage', { cookie: b })).data.usage.learnerMessages, 0)
})

test('Continue last doubt reauthorizes the question and chooses its actual visible discussion over a newer empty chat', async t => {
  const f = await fixture(t, { env: siteEnv })
  let cookie = await f.site({ questions: [question] })
  const first = await f.request('/conversations', { cookie, body: { questionId: question.id } })
  const originalId = first.data.conversation.id
  f.store.commitTurn('site-user', originalId, 'explanation', { userText: 'PRIVATE DOUBT', assistantText: 'PRIVATE EXPLANATION' })
  const empty = await f.request('/conversations', { cookie, body: { questionId: question.id, newChat: true } })
  assert.notEqual(empty.data.conversation.id, originalId)
  cookie = await f.site({ cookie })
  assert.equal((await f.request('/conversations', { cookie, body: { questionId: question.id, resumeLastDoubt: true } })).status, 403)
  cookie = await f.site({ cookie, questions: [question] })
  assert.equal((await f.request('/conversations', { cookie, body: { questionId: question.id } })).data.conversation.id, empty.data.conversation.id)
  const resumed = await f.request('/conversations', { cookie, body: { questionId: question.id, resumeLastDoubt: true } })
  assert.equal(resumed.data.conversation.id, originalId)
  assert.equal(resumed.data.messages.length, 2)
  assert.equal((await f.request('/conversations', { cookie, body: { questionId: question.id, newChat: true, resumeLastDoubt: true } })).status, 400)
  // A new hint-only authorization must not resume the saved explanation body.
  cookie = await f.site({ cookie, questions: [{ ...question, mode: 'hint' }] })
  const hint = await f.request('/conversations', { cookie, body: { questionId: question.id, resumeLastDoubt: true } })
  assert.equal(hint.status, 200)
  assert.notEqual(hint.data.conversation.id, originalId)
  assert.deepEqual(hint.data.messages, [])
  assert.doesNotMatch(JSON.stringify(hint.data), /PRIVATE/)
  f.store.commitTurn('site-user', hint.data.conversation.id, 'hint', { userText: 'Give a hint.', assistantText: 'Look at the repeated terms.', hintOnly: true })
  const again = await f.request('/conversations', { cookie, body: { questionId: question.id, resumeLastDoubt: true } })
  assert.equal(again.data.conversation.id, hint.data.conversation.id)
  assert.equal(again.data.messages.length, 2)
  cookie = await f.site({ cookie, questions: [{ ...question, id: 'new-question-version' }] })
  assert.equal((await f.request('/conversations', { cookie, body: { questionId: question.id, resumeLastDoubt: true } })).status, 403)
  const fresh = await f.request('/conversations', { cookie, body: { questionId: 'new-question-version', resumeLastDoubt: true } })
  assert.equal(fresh.status, 200); assert.deepEqual(fresh.data.messages, [])
})

test('dashboard feedback and retry are owned, idempotent, preserve the original request, and do not alter learning progress', async t => {
  const inputs = []; let fail = false
  const f = await fixture(t, { textProvider: async (_config, input) => { inputs.push(input); if (fail) throw new ProviderError('TEST_UNAVAILABLE', 'Temporarily unavailable.'); return `Reply ${inputs.length}` } })
  const cookie = await f.login(); const opened = await f.dashboard(cookie); const id = opened.conversation.id
  const base = `/dashboard/conversations/${id}`
  const body = { message: 'Choose a useful next step.', clientTurnId: 'plan' }
  const original = await f.request(`${base}/turns`, { cookie, body })
  assert.equal((await f.request(`${base}/turns`, { cookie, body })).status, 200)
  assert.equal(inputs.length, 1)
  const messageId = original.data.messages.at(-1).id
  for (const rating of ['up', 'up', 'down']) {
    const feedback = await f.request(`${base}/feedback`, { cookie, body: { messageId, rating } })
    assert.deepEqual(feedback.data, { messageId, feedback: rating })
  }
  assert.equal((await f.request(`${base}/feedback`, { cookie, body: { messageId: original.data.messages[0].id, rating: 'up' } })).status, 404)
  const before = (await f.request(base, { cookie })).data
  const retryBody = { messageId, clientTurnId: 'retry', language: 'hi' }
  fail = true
  assert.equal((await f.request(`${base}/retry`, { cookie, body: retryBody })).status, 502)
  assert.deepEqual((await f.request(base, { cookie })).data, before)
  fail = false
  const retried = await f.request(`${base}/retry`, { cookie, body: retryBody })
  assert.equal(retried.status, 200)
  assert.equal(inputs[2].message, body.message)
  // The reply language follows the learner automatically, whatever the request sends.
  assert.equal(inputs[2].language, 'auto')
  assert.deepEqual(inputs[2].history, [])
  assert.equal(retried.data.messages.length, 2)
  assert.equal(retried.data.messages.at(-1).id, messageId)
  assert.equal(retried.data.messages.at(-1).feedback, undefined)
  assert.deepEqual(retried.data.progress, before.progress)
  assert.equal((await f.request(`${base}/retry`, { cookie, body: retryBody })).status, 200)
  assert.equal(inputs.length, 3)
  assert.equal((await f.request(`${base}/retry`, { cookie, body: { ...retryBody, clientTurnId: 'tamper', message: 'Replaced prompt' } })).status, 400)
  assert.equal((await f.request(`${base}/turns`, { cookie, body: { message: 'Hint please.', clientTurnId: 'hint', mode: 'hint' } })).status, 400)
  const other = await f.login('learner-b')
  assert.equal((await f.request(`${base}/retry`, { cookie: other, body: { ...retryBody, clientTurnId: 'other' } })).status, 404)
  assert.equal((await f.request(`${base}/feedback`, { cookie: other, body: { messageId, rating: 'up' } })).status, 404)
  await f.request(`${base}/turns`, { cookie, body: { message: 'Summarize my progress.', intent: 'summary', clientTurnId: 'summary' } })
  assert.equal((await f.request(`${base}/retry`, { cookie, body: { messageId, clientTurnId: 'old-reply' } })).status, 409)
  assert.equal((await f.request(base, { cookie })).data.retryableMessageId, null)
  assert.equal((await f.request('/dashboard/usage', { cookie })).data.usage.learnerMessages, 2)
  assert.equal(f.store.getProgress('learner-a').doubtsAsked, 0)
})

test('dashboard work shares question locks and late replies cannot commit after session replacement', async t => {
  let release; let started
  const gate = new Promise(resolve => { release = resolve })
  const began = new Promise(resolve => { started = resolve })
  const f = await fixture(t, { textProvider: async () => { started(); await gate; return 'Late reply.' } })
  const cookie = await f.login(); const dash = await f.dashboard(cookie)
  const q = await f.request('/conversations', { cookie, body: { questionId: 'q01' } })
  const pending = f.request(`/dashboard/conversations/${dash.conversation.id}/turns`, { cookie, body: { message: 'Choose a next step.', clientTurnId: 'pending' } })
  await began
  assert.equal((await f.request(`/conversations/${q.data.conversation.id}/turns`, { cookie, body: { message: 'Explain this.', clientTurnId: 'question' } })).status, 409)
  assert.equal((await f.request('/dashboard/conversations', { cookie, body: { newChat: true } })).status, 409)
  const replacement = await f.login('learner-a', cookie)
  release()
  assert.equal((await pending).status, 409)
  assert.deepEqual((await f.request(`/dashboard/conversations/${dash.conversation.id}`, { cookie: replacement })).data.messages, [])
  assert.equal((await f.request('/dashboard', { cookie })).status, 401)
  assert.equal(f.store.getProgress('learner-a').doubtsAsked, 0)
})

test('dashboard voice requires a signed capability and preserves overall facts without incrementing question doubts', async t => {
  let captured; let starts = 0
  const f = await fixture(t, { env: siteEnv, liveFactory: (client, options) => {
    captured = options; starts++
    client.once('close', options.onDone)
    return { close: async () => { client.close(); options.onDone() } }
  } })
  let cookie = await f.site()
  let dash = await f.dashboard(cookie)
  assert.equal((await f.request(`/dashboard/conversations/${dash.conversation.id}/voice-ticket`, { cookie, body: {} })).status, 403)
  assert.equal((await f.request(`/dashboard/conversations/${dash.conversation.id}/voice-ticket`, { cookie, body: { voiceAvailable: true } })).status, 400)
  const siteProgress = { status: 'included', asOf: new Date(Math.floor(Date.now() / 1000) * 1000).toISOString(), coverage: 'whole_site', scopeLabel: 'All recorded Clymber activity', questionsAttempted: 42, mocksCompleted: 2 }
  cookie = await f.site({ cookie, dashboard: { siteProgress, voiceAvailable: true } })
  dash = await f.dashboard(cookie)
  const before = f.store.getProgress('site-user')
  const ticket = await f.request(`/dashboard/conversations/${dash.conversation.id}/voice-ticket`, { cookie, body: { language: 'hi' } })
  assert.equal(ticket.status, 200)
  assert.equal(starts, 0)
  const socket = new WebSocket(f.base.replace('http:', 'ws:') + ticket.data.wsPath, { headers: { cookie, origin: f.config.publicOrigin } })
  await once(socket, 'open')
  assert.equal(starts, 1)
  assert.deepEqual(captured.history, [])
  assert.match(captured.systemInstruction, /Do not repeat the dashboard greeting/)
  assert.deepEqual(captured.getProgress().siteProgress, siteProgress)
  captured.onTranscript({ role: 'USER', text: 'What should I work on next?', interrupted: false })
  captured.onTranscript({ role: 'ASSISTANT', text: 'Choose a practice topic.', interrupted: false })
  assert.deepEqual(f.store.getProgress('site-user'), before)
  assert.equal(f.store.getLastDoubt('site-user'), null)
  assert.equal((await f.request('/dashboard/usage', { cookie })).data.usage.voiceReplies, 1)
  assert.equal((await f.request(`/dashboard/conversations/${dash.conversation.id}`, { cookie })).data.retryableMessageId, null)
  const closed = once(socket, 'close'); socket.close(); await closed
  // A previously issued ticket is cancelled when a fresh text-only scope replaces it.
  const oldTicket = await f.request(`/dashboard/conversations/${dash.conversation.id}/voice-ticket`, { cookie, body: {} })
  cookie = await f.site({ cookie, dashboard: { siteProgress, voiceAvailable: false } })
  await new Promise(resolve => {
    const rejected = new WebSocket(f.base.replace('http:', 'ws:') + oldTicket.data.wsPath, { headers: { cookie, origin: f.config.publicOrigin } })
    rejected.on('error', error => { assert.match(error.message, /401|403/); resolve() })
    rejected.on('open', () => { assert.fail('A replaced voice capability must not open a socket.') })
  })
  assert.equal(starts, 1)
})
