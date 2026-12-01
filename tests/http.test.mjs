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

async function fixture(t, { env = {}, ...options } = {}) {
  const store = createStore(':memory:')
  const config = loadConfig({ CLY_PROVIDER: 'mock', ...env })
  const app = createApp({ config, store, ...options })
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening')
  const base = `http://127.0.0.1:${app.server.address().port}`
  t.after(async () => { await app.close(); store.close() })
  async function request(path, { cookie, body, method = body === undefined ? 'GET' : 'POST', origin = config.publicOrigin, ...rest } = {}) {
    const response = await fetch(`${base}/api/cly${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), ...rest })
    return { response, status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  async function login(profileId = 'learner-a') { const result = await request('/demo/login', { body: { profileId } }); assert.equal(result.status, 200, JSON.stringify(result.data)); return result.cookie }
  async function open(cookie, questionId = 'q01') { const result = await request('/conversations', { cookie, body: { questionId } }); assert.equal(result.status, 200, JSON.stringify(result.data)); return result.data.conversation.id }
  return { ...app, base, request, login, open }
}

test('health is safe; session and curriculum need authenticated profile', async t => {
  const f = await fixture(t)
  assert.equal((await f.request('/health')).data.provider, 'mock')
  assert.equal((await f.request('/session')).data.authenticated, false)
  assert.equal((await f.request('/questions')).status, 401)
  const cookie = await f.login()
  const response = await f.request('/questions', { cookie })
  assert.equal(response.data.questions.length, 83)
  assert.equal(response.data.questions.filter(question => question.bankId === 'tutor15').length, 15)
  assert.equal(response.data.questions.filter(question => question.bankId === 'cat2025-slot1-full').length, 68)
  assert.equal(response.data.questions[0].displayNumber, 1)
  assert.equal(response.data.questions[0].answer, undefined)
  assert.equal((await f.request('/session', { cookie })).data.profile.displayName, 'Aditi')
})
test('uploaded paper lists complete question context without exposing its answer key and guards source access', async t => {
  const f = await fixture(t)
  const sourcePath = '/api/cly/papers/cat2025-slot1-full/source'
  assert.equal((await fetch(f.base + sourcePath)).status, 401)
  const cookie = await f.login()
  const list = (await f.request('/questions', { cookie })).data
  assert.deepEqual(list.banks.map(bank => bank.questionCount), [15, 68])
  const item = list.questions.find(question => question.id === 'cat2025-slot1-q06')
  assert.ok(item.context.length > 1000)
  assert.equal(item.options.length, 4)
  assert.equal(item.referenceStatus, 'needs_review')
  for (const key of ['answer', 'providedAnswerKey', 'answer_key', 'solution_steps', 'referenceNote']) assert.equal(item[key], undefined)
  const response = await fetch(f.base + sourcePath, { headers: { cookie } })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'application/pdf')
  assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString(), '%PDF-')
  assert.equal((await fetch(f.base + '/api/cly/papers/unknown/source', { headers: { cookie } })).status, 404)
})
test('old and uploaded question numbers keep independent saved histories and progress', async t => {
  const f = await fixture(t); const cookie = await f.login()
  const oldChat = await f.open(cookie, 'q01')
  await f.request(`/conversations/${oldChat}/turns`, { cookie, body: { message: 'Explain.', clientTurnId: 'old-paper' } })
  await f.request('/progress', { cookie, body: { questionId: 'q01', status: 'understood' } })
  const newChat = await f.open(cookie, 'cat2025-slot1-q01')
  assert.notEqual(oldChat, newChat)
  assert.equal((await f.request(`/conversations/${newChat}`, { cookie })).data.messages.length, 0)
  const result = await f.request(`/conversations/${newChat}/turns`, { cookie, body: { message: 'Explain.', clientTurnId: 'new-paper' } })
  assert.match(result.data.messages.at(-1).contentMarkdown, /Option 1/)
  const progress = (await f.request('/progress', { cookie })).data.progress
  assert.equal(progress.items.find(item => item.questionId === 'q01').status, 'understood')
  assert.equal(progress.items.find(item => item.questionId === 'cat2025-slot1-q01').status, 'in_progress')
  assert.match((await f.request(`/conversations/${oldChat}`, { cookie })).data.messages.at(-1).contentMarkdown, /18/)
})
test('a saved pre-upgrade demo session receives the new paper without losing its old conversation', async t => {
  const f = await fixture(t)
  f.store.upsertUser({ id: 'learner-a', displayName: 'Aditi' })
  f.store.saveQuestion('learner-a', { id: 'q01', topic: 'Old saved question', stem: 'Existing reference.', answer: '18' })
  const chat = f.store.openConversation('learner-a', 'q01')
  f.store.appendMessage('learner-a', chat.id, { role: 'ASSISTANT', contentMarkdown: 'Existing saved explanation.', mode: 'TEXT' })
  f.store.setProgress('learner-a', 'q01', 'understood')
  const cookie = `cly_session=${f.store.createSession('learner-a')}`
  assert.equal((await f.request('/session', { cookie })).data.authenticated, true)
  assert.equal((await f.request('/questions', { cookie })).data.questions.length, 83)
  const restored = (await f.request(`/conversations/${chat.id}`, { cookie })).data
  assert.equal(restored.messages[0].contentMarkdown, 'Existing saved explanation.')
  assert.equal(restored.progress.items.find(item => item.questionId === 'q01').status, 'understood')
})
test('demo login requires trusted origin and accepts no browser identity override', async t => {
  const f = await fixture(t)
  assert.equal((await f.request('/demo/login', { body: { profileId: 'learner-a' }, origin: 'https://evil.invalid' })).status, 403)
  assert.equal((await f.request('/demo/login', { body: { profileId: 'learner-a' }, origin: null })).status, 403)
  assert.equal((await f.request('/demo/login', { body: { profileId: 'learner-a', userId: 'victim' } })).status, 400)
})
test('text, exact reference, explicit understanding and on-demand summary work end to end', async t => {
  const f = await fixture(t); const cookie = await f.login(); const id = await f.open(cookie)
  const turn = await f.request(`/conversations/${id}/turns`, { cookie, body: { message: 'Explain this question.', clientTurnId: 'first' } })
  assert.equal(turn.status, 200); assert.match(turn.data.messages[1].contentMarkdown, /Answer: 18/)
  assert.equal(turn.data.progress.discussed, 1); assert.equal(turn.data.progress.understood, 0)
  const marked = await f.request('/progress', { cookie, body: { questionId: 'q01', status: 'understood' } })
  assert.equal(marked.data.progress.understood, 1)
  const summary = await f.request(`/conversations/${id}/turns`, { cookie, body: { message: 'Summarize my progress.', clientTurnId: 'summary' } })
  assert.match(summary.data.messages.at(-1).contentMarkdown, /marked 1 as understood/)
  assert.equal(summary.data.progress.doubtsAsked, 1)
  assert.equal(summary.data.progress.discussed, 1)
})
test('repeated client turn does not call provider or double-count', async t => {
  let calls = 0
  const f = await fixture(t, { textProvider: async () => { calls++; return 'Answer 18.' } })
  const cookie = await f.login(); const id = await f.open(cookie)
  const opts = { cookie, body: { message: 'Explain', clientTurnId: 'retry-same-id' } }
  const one = await f.request(`/conversations/${id}/turns`, opts)
  const two = await f.request(`/conversations/${id}/turns`, opts)
  assert.equal(calls, 1); assert.equal(two.data.messages.length, 2)
  assert.equal(one.data.messages[1].id, two.data.messages[1].id)
  assert.equal(two.data.progress.doubtsAsked, 1)
})
test('separate profiles cannot access or mutate another learner conversation', async t => {
  const f = await fixture(t); const a = await f.login('learner-a'); const id = await f.open(a)
  await f.request('/progress', { cookie: a, body: { questionId: 'q01', status: 'understood' } })
  const b = await f.login('learner-b')
  assert.equal((await f.request(`/conversations/${id}`, { cookie: b })).status, 404)
  assert.equal((await f.request(`/conversations/${id}/turns`, { cookie: b, body: { message: 'hi', clientTurnId: 'bad' } })).status, 404)
  assert.equal((await f.request('/progress', { cookie: b })).data.progress.understood, 0)
  assert.equal((await f.request('/progress', { cookie: a })).data.progress.understood, 1)
})
test('failed provider produces no fabricated saved exchange or understanding', async t => {
  const f = await fixture(t, { textProvider: async () => { throw new ProviderError('GEMINI_PERMISSION', 'Permission denied.') } })
  const cookie = await f.login(); const id = await f.open(cookie)
  const result = await f.request(`/conversations/${id}/turns`, { cookie, body: { message: 'Explain', clientTurnId: 'failed' } })
  assert.equal(result.status, 502); assert.equal(result.data.error.code, 'GEMINI_PERMISSION')
  assert.equal((await f.request(`/conversations/${id}`, { cookie })).data.messages.length, 0)
  assert.equal((await f.request('/progress', { cookie })).data.progress.discussed, 0)
})
test('mock voice is explicit and logout invalidates session', async t => {
  const f = await fixture(t); const cookie = await f.login(); const id = await f.open(cookie)
  const voice = await f.request(`/conversations/${id}/voice-ticket`, { cookie, body: {} })
  assert.equal(voice.status, 409); assert.equal(voice.data.error.code, 'MOCK_VOICE_UNAVAILABLE')
  assert.equal((await f.request('/logout', { cookie, method: 'POST' })).status, 200)
  assert.equal((await f.request('/questions', { cookie })).status, 401)
})
test('new question creates independent history and new chat preserves learning state', async t => {
  const f = await fixture(t); const cookie = await f.login(); const id = await f.open(cookie)
  await f.request(`/conversations/${id}/turns`, { cookie, body: { message: 'Explain', clientTurnId: 'q01' } })
  const second = await f.open(cookie, 'q02')
  assert.equal((await f.request(`/conversations/${second}`, { cookie })).data.messages.length, 0)
  const fresh = await f.request('/conversations', { cookie, body: { questionId: 'q01', newChat: true } })
  assert.notEqual(fresh.data.conversation.id, id)
  assert.equal(fresh.data.messages.length, 0); assert.equal(fresh.data.progress.discussed, 1)
})
test('key missing is diagnosed before a voice ticket is issued', async t => {
  const f = await fixture(t, { env: { CLY_PROVIDER: 'gemini' } }); const cookie = await f.login(); const id = await f.open(cookie)
  const result = await f.request(`/conversations/${id}/voice-ticket`, { cookie, body: {} })
  assert.equal(result.status, 503); assert.equal(result.data.error.code, 'GEMINI_KEY_MISSING')
})
test('logout cancels an in-flight reply and cannot save it after the session changed', async t => {
  let entered, finish
  const started = new Promise(resolve => { entered = resolve })
  const gate = new Promise(resolve => { finish = resolve })
  let providerSignal
  const f = await fixture(t, { textProvider: async (_config, input) => {
    providerSignal = input.signal; entered(); await gate; return 'This stale reply must not be stored.'
  } })
  const cookie = await f.login(); const id = await f.open(cookie)
  const pending = f.request(`/conversations/${id}/turns`, { cookie, body: { message: 'Explain', clientTurnId: 'cancel-on-logout' } })
  await started
  assert.equal((await f.request('/logout', { cookie, method: 'POST' })).status, 200)
  assert.equal(providerSignal.aborted, true)
  finish()
  const cancelled = await pending
  assert.equal(cancelled.status, 409); assert.equal(cancelled.data.error.code, 'CANCELLED')
  const newCookie = await f.login()
  assert.equal((await f.request(`/conversations/${id}`, { cookie: newCookie })).data.messages.length, 0)
  assert.equal((await f.request('/progress', { cookie: newCookie })).data.progress.discussed, 0)
})
test('hint follow-ups retain only messages explicitly saved as hint-only', async t => {
  let received
  const f = await fixture(t, { textProvider: async (_config, input) => { received = input; return 'Use the repeated difference as one quantity.' } })
  const cookie = await f.login(); const id = await f.open(cookie)
  await f.request(`/conversations/${id}/turns`, { cookie, body: { message: 'A hint please', mode: 'hint', clientTurnId: 'hint-one' } })
  const follow = await f.request(`/conversations/${id}/turns`, { cookie, body: { message: 'Why that quantity?', mode: 'hint', clientTurnId: 'hint-two' } })
  assert.equal(follow.status, 200)
  assert.equal(received.history.length, 2)
  assert.ok(received.history.every(message => message.hintOnly === true))
  assert.ok(follow.data.messages.every(message => message.hintOnly === true))
})
test('signed website session refuses demo login, token replay, foreign and old question scope', async t => {
  const secret = 'test-only-strong-secret-of-at-least-32-characters'
  const f = await fixture(t, { env: { CLY_MODE: 'site', CLY_PROVIDER: 'gemini', CLY_PUBLIC_ORIGIN: 'https://clymber.example', CLY_SITE_SECRET: secret, GEMINI_API_KEY: 'fake-test-key-not-real' }, textProvider: async (_config, input) => { assert.equal(input.question.mode, 'hint'); return 'One hint.' } })
  assert.equal((await f.request('/demo/login', { body: { profileId: 'learner-a' } })).status, 404)
  const sign = id => signSiteToken({ sub: 'site-user-1', name: 'Learner', iat: Math.floor(Date.now()/1000), exp: Math.floor(Date.now()/1000)+60, nonce: randomBytes(24).toString('base64url'), questions: [{ id, topic: 'Algebra', stem: 'Find x when x + 1 = 4.', mode: 'hint', answer: 'SHOULD_BE_STRIPPED' }] }, secret)
  const token = sign('site-q1')
  const first = await f.request('/site/session', { body: { token } }); assert.equal(first.status, 200)
  assert.match(first.response.headers.get('set-cookie'), /Secure/)
  assert.equal((await f.request('/site/session', { body: { token } })).status, 401)
  const id = await f.open(first.cookie, 'site-q1')
  const response = await f.request(`/conversations/${id}/turns`, { cookie: first.cookie, body: { message: 'Full answer', mode: 'explain', clientTurnId: 'ceiling' } })
  assert.equal(response.status, 200)
  const next = await f.request('/site/session', { cookie: first.cookie, body: { token: sign('site-q2') } })
  assert.deepEqual((await f.request('/questions', { cookie: next.cookie })).data.questions.map(q => q.id), ['site-q2'])
  assert.equal((await f.request(`/conversations/${id}`, { cookie: next.cookie })).status, 403)
  assert.equal((await f.request('/conversations', { cookie: next.cookie, body: { questionId: 'site-q1' } })).status, 403)
  assert.equal((await f.request('/questions', { cookie: first.cookie })).status, 401)
})
test('voice ticket is one-use, session-bound and current user progress is injected server-side', async t => {
  let attached = 0; let captured
  const f = await fixture(t, { env: { CLY_PROVIDER: 'gemini', GEMINI_API_KEY: 'fake-test-key-not-real' }, liveFactory: (client, options) => {
    attached++; captured = options
    client.send(JSON.stringify({ type: 'ready', model: options.model, voice: options.voice }))
    client.on('close', options.onDone)
    return { close: async () => { client.close(); options.onDone() } }
  } })
  const a = await f.login('learner-a'); const id = await f.open(a)
  await f.request('/progress', { cookie: a, body: { questionId: 'q01', status: 'understood' } })
  const ticket = (await f.request(`/conversations/${id}/voice-ticket`, { cookie: a, body: {} })).data
  const b = await f.login('learner-b')
  async function rejected(cookie, origin = f.config.publicOrigin) {
    const ws = new WebSocket(f.base.replace('http:', 'ws:') + ticket.wsPath, { headers: { cookie, origin } })
    ws.on('error', () => {})
    await once(ws, 'unexpected-response').then(([,res]) => { assert.ok([401,403,409].includes(res.statusCode)); res.resume(); ws.terminate() })
  }
  await rejected(b)
  const ws = new WebSocket(f.base.replace('http:', 'ws:') + ticket.wsPath, { headers: { cookie: a, origin: f.config.publicOrigin } })
  await once(ws, 'open')
  assert.equal(attached, 1); assert.equal(captured.getProgress().understood, 1)
  assert.match(captured.systemInstruction, /"answer":"18"/)
  await rejected(a)
  ws.close(); await once(ws, 'close')
})
