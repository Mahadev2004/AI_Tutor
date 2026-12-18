import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createApp } from '../server/app.mjs'
import { createStore } from '../server/store.mjs'
import { loadConfig } from '../server/config.mjs'
import { signSiteToken } from '../server/auth.mjs'
import { ProviderError } from '../server/provider.mjs'

const siteSecret = 'test-only-ui-controls-signing-secret-32-characters'
async function fixture(t, { env = {}, ...options } = {}) {
  const store = createStore(':memory:')
  const config = loadConfig({ CLY_PROVIDER: 'mock', ...(env.CLY_MODE === 'site' ? { CLY_PROVIDER: 'gemini', GEMINI_API_KEY: 'fake-test-key-not-real' } : {}), ...env })
  const app = createApp({ config, store, textProvider: async () => 'A saved test reply.', ...options })
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening')
  const base = `http://127.0.0.1:${app.server.address().port}`
  t.after(async () => { await app.close(); store.close() })
  async function request(path, { cookie, body, origin = config.publicOrigin } = {}) {
    const response = await fetch(`${base}/api/cly${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  async function login(profileId = 'learner-a') {
    const result = await request('/demo/login', { body: { profileId } }); assert.equal(result.status, 200); return result.cookie
  }
  async function open(cookie, questionId = 'q01', newChat = false) {
    const result = await request('/conversations', { cookie, body: { questionId, newChat } }); assert.equal(result.status, 200); return result.data.conversation.id
  }
  async function turn(cookie, conversationId, message = 'Explain this step.', extras = {}) {
    const result = await request(`/conversations/${conversationId}/turns`, { cookie, body: { message, clientTurnId: randomBytes(12).toString('hex'), ...extras } })
    assert.equal(result.status, 200, JSON.stringify(result.data)); return result.data
  }
  async function siteSession(questionId, mode = 'explain', cookie, user = 'site-user') {
    const now = Math.floor(Date.now() / 1000)
    const token = signSiteToken({ sub: user, name: 'Learner', iat: now, exp: now + 60, nonce: randomBytes(24).toString('base64url'), questions: [{ id: questionId, topic: 'Algebra', stem: 'Find x when x + 1 = 4.', mode, answer: '3' }] }, siteSecret)
    const result = await request('/site/session', { cookie, body: { token } }); assert.equal(result.status, 200); return result.cookie
  }
  return { ...app, request, login, open, turn, siteSession }
}

test('chat history and usage contain only the learner current-question activity', async t => {
  const f = await fixture(t)
  assert.equal((await f.request('/conversations?questionId=q01')).status, 401)
  assert.equal((await f.request('/usage?questionId=q01')).status, 401)
  const a = await f.login()
  const first = await f.open(a)
  assert.deepEqual((await f.request('/conversations?questionId=q01', { cookie: a })).data.conversations, [])
  await f.turn(a, first, 'Why use the repeated difference?')
  const second = await f.open(a, 'q01', true)
  await f.turn(a, second, 'A shorter explanation please.')
  const other = await f.open(a, 'q02')
  await f.turn(a, other, 'ANOTHER_QUESTION_PRIVATE_TEXT')
  const history = await f.request('/conversations?questionId=q01', { cookie: a })
  assert.equal(history.status, 200)
  assert.deepEqual(history.data.conversations.map(item => item.id), [second, first])
  assert.ok(history.data.conversations.every(item => item.questionId === 'q01' && item.messageCount === 2 && item.createdAt && item.updatedAt))
  assert.equal(history.data.conversations[1].preview, 'Why use the repeated difference?')
  assert.doesNotMatch(JSON.stringify(history.data), /ANOTHER_QUESTION/)
  assert.equal((await f.request(`/conversations/${first}`, { cookie: a })).data.messages[0].contentMarkdown, 'Why use the repeated difference?')
  assert.deepEqual((await f.request('/usage?questionId=q01', { cookie: a })).data.usage,
    { scope: 'question', questionId: 'q01', conversations: 2, learnerMessages: 2, tutorMessages: 2, textReplies: 2, voiceReplies: 0 })
  for (const path of ['/conversations', '/usage', '/conversations?questionId=q01&questionId=q02', '/usage?questionId=q01&userId=learner-b']) assert.equal((await f.request(path, { cookie: a })).status, 400)
  assert.equal((await f.request('/usage?questionId=missing', { cookie: a })).status, 404)
  const b = await f.login('learner-b')
  assert.deepEqual((await f.request('/conversations?questionId=q01', { cookie: b })).data.conversations, [])
  assert.equal((await f.request('/usage?questionId=q01', { cookie: b })).data.usage.learnerMessages, 0)
  assert.equal((await f.request(`/conversations/${first}`, { cookie: b })).status, 404)
})

test('reply feedback is idempotent, changeable, assistant-only and owned', async t => {
  const f = await fixture(t); const a = await f.login(); const id = await f.open(a)
  const result = await f.turn(a, id)
  const messageId = result.messages.at(-1).id
  const path = `/conversations/${id}/feedback`
  for (const rating of ['up', 'up', 'down', null]) {
    const response = await f.request(path, { cookie: a, body: { messageId, rating } })
    assert.equal(response.status, 200)
    assert.deepEqual(response.data, { messageId, feedback: rating })
    assert.equal((await f.request(`/conversations/${id}`, { cookie: a })).data.messages.at(-1).feedback, rating ?? undefined)
  }
  assert.equal((await f.request(path, { cookie: a, body: { messageId: result.messages[0].id, rating: 'up' } })).status, 404)
  assert.equal((await f.request(path, { cookie: a, body: { messageId, rating: 'mastered' } })).status, 400)
  assert.equal((await f.request(path, { cookie: a, body: { messageId, rating: 'up', userId: 'learner-b' } })).status, 400)
  assert.equal((await f.request(path, { cookie: a, origin: 'https://foreign.example', body: { messageId, rating: 'up' } })).status, 403)
  const other = await f.open(a, 'q02')
  assert.equal((await f.request(`/conversations/${other}/feedback`, { cookie: a, body: { messageId, rating: 'up' } })).status, 404)
  const b = await f.login('learner-b')
  assert.equal((await f.request(path, { cookie: b, body: { messageId, rating: 'up' } })).status, 404)
  assert.equal(result.progress.understood, 0)
})

test('reopening resumes a restored chat after its follow-up while a newer empty chat still takes precedence', () => {
  let time = 1000
  const store = createStore(':memory:', { now: () => time })
  try {
    for (const id of ['learner-a', 'learner-b']) {
      store.upsertUser({ id, displayName: id })
      for (const question of ['question-a', 'question-b']) store.saveQuestion(id, { id: question, topic: 'Algebra', stem: 'Find x.' })
    }
    const a = store.openConversation('learner-a', 'question-a')
    store.commitTurn('learner-a', a.id, 'a-first', { userText: 'First question.', assistantText: 'First reply.' })
    time = 2000
    const b = store.openConversation('learner-a', 'question-a', { newChat: true })
    assert.equal(store.openConversation('learner-a', 'question-a').id, b.id)
    store.commitTurn('learner-a', b.id, 'b-first', { userText: 'A separate approach.', assistantText: 'Second reply.' })
    // The learner restores A through Past chats, then continues its discussion.
    assert.equal(store.getConversation('learner-a', a.id).id, a.id)
    time = 3000
    store.commitTurn('learner-a', a.id, 'a-followup', { userText: 'Explain that step in A.', assistantText: 'Follow-up in A.' })
    assert.equal(store.openConversation('learner-a', 'question-a').id, a.id)
    assert.equal(store.listConversations('learner-a', 'question-a')[0].id, a.id)
    time = 4000
    const otherQuestion = store.openConversation('learner-a', 'question-b')
    store.commitTurn('learner-a', otherQuestion.id, 'other-question', { userText: 'Elsewhere.', assistantText: 'Other question.' })
    const otherUser = store.openConversation('learner-b', 'question-a')
    store.commitTurn('learner-b', otherUser.id, 'other-user', { userText: 'Another learner.', assistantText: 'Private reply.' })
    assert.equal(store.openConversation('learner-a', 'question-a').id, a.id)
    time = 5000
    const empty = store.openConversation('learner-a', 'question-a', { newChat: true })
    assert.equal(store.openConversation('learner-a', 'question-a').id, empty.id)
    assert.equal(store.getProgress('learner-a').doubtsAsked, 4)
  } finally { store.close() }
})

test('retry uses the stored request and hint mode, replaces its reply and does not count a new doubt', async t => {
  const inputs = []
  const f = await fixture(t, { textProvider: async (_config, input) => { inputs.push(input); return `Checked response ${inputs.length}` } })
  const cookie = await f.login(); const id = await f.open(cookie)
  await f.turn(cookie, id, 'PREVIOUS_EXPLANATION')
  const original = await f.turn(cookie, id, 'One hint about this exact step.', { mode: 'hint' })
  const messageId = original.messages.at(-1).id
  assert.equal(original.retryableMessageId, messageId)
  await f.request(`/conversations/${id}/feedback`, { cookie, body: { messageId, rating: 'down' } })
  const retryBody = { messageId, clientTurnId: 'retry-one', language: 'hi' }
  const retry = await f.request(`/conversations/${id}/retry`, { cookie, body: retryBody })
  assert.equal(retry.status, 200)
  assert.equal(inputs.length, 3)
  assert.equal(inputs[2].message, 'One hint about this exact step.')
  assert.equal(inputs[2].mode, 'hint')
  assert.equal(inputs[2].language, 'auto') // automatic, even when a language is sent
  assert.deepEqual(inputs[2].history, [])
  assert.equal(retry.data.messages.length, 4)
  assert.equal(retry.data.messages.at(-1).id, messageId)
  assert.equal(retry.data.messages.at(-1).contentMarkdown, 'Checked response 3')
  assert.equal(retry.data.messages.at(-1).feedback, undefined)
  assert.equal(retry.data.messages.at(-1).hintOnly, true)
  assert.deepEqual(retry.data.progress, original.progress)
  assert.equal((await f.request('/usage?questionId=q01', { cookie })).data.usage.learnerMessages, 2)
  assert.equal((await f.request(`/conversations/${id}/retry`, { cookie, body: retryBody })).status, 200)
  assert.equal(inputs.length, 3)
  assert.equal((await f.request(`/conversations/${id}/retry`, { cookie, body: { ...retryBody, messageId: original.messages[1].id } })).status, 400)
  assert.equal((await f.request(`/conversations/${id}/retry`, { cookie, body: { ...retryBody, clientTurnId: 'tampered', message: 'Replace prompt' } })).status, 400)
  assert.equal((await f.request(`/conversations/${id}/retry`, { cookie, body: { ...retryBody, clientTurnId: 'tampered-mode', mode: 'explain' } })).status, 400)
})

test('failed retry preserves the prior reply and feedback and permits the same retry ID after recovery', async t => {
  let fail = false; let calls = 0
  const f = await fixture(t, { textProvider: async () => { calls++; if (fail) throw new ProviderError('TEST_UNAVAILABLE', 'Test provider unavailable.'); return `Reply ${calls}` } })
  const cookie = await f.login(); const id = await f.open(cookie)
  const original = await f.turn(cookie, id)
  const messageId = original.messages.at(-1).id
  await f.request(`/conversations/${id}/feedback`, { cookie, body: { messageId, rating: 'up' } })
  const before = (await f.request(`/conversations/${id}`, { cookie })).data
  fail = true
  const body = { messageId, clientTurnId: 'recoverable-retry' }
  assert.equal((await f.request(`/conversations/${id}/retry`, { cookie, body })).status, 502)
  assert.deepEqual((await f.request(`/conversations/${id}`, { cookie })).data, before)
  fail = false
  const recovered = await f.request(`/conversations/${id}/retry`, { cookie, body })
  assert.equal(recovered.status, 200)
  assert.equal(recovered.data.messages.at(-1).contentMarkdown, 'Reply 3')
  assert.deepEqual(recovered.data.progress, before.progress)
})

test('only a latest completed text exchange is retryable, never older, interrupted, summary or voice output', async t => {
  const f = await fixture(t); const cookie = await f.login(); const id = await f.open(cookie)
  const first = await f.turn(cookie, id)
  const olderId = first.messages.at(-1).id
  await f.turn(cookie, id, 'A follow-up question.')
  assert.equal((await f.request(`/conversations/${id}/retry`, { cookie, body: { messageId: olderId, clientTurnId: 'old-reply' } })).status, 409)
  const summary = await f.turn(cookie, id, 'Summarize my progress.', { intent: 'summary' })
  assert.equal(summary.retryableMessageId, null)
  assert.equal((await f.request(`/conversations/${id}/retry`, { cookie, body: { messageId: summary.messages.at(-1).id, clientTurnId: 'summary-retry' } })).status, 409)
  f.store.appendMessage('learner-a', id, { role: 'USER', contentMarkdown: 'Spoken question.', mode: 'VOICE' })
  const voice = f.store.appendMessage('learner-a', id, { role: 'ASSISTANT', contentMarkdown: 'Spoken reply.', mode: 'VOICE' })
  assert.equal((await f.request(`/conversations/${id}`, { cookie })).data.retryableMessageId, null)
  assert.equal((await f.request(`/conversations/${id}/retry`, { cookie, body: { messageId: voice.id, clientTurnId: 'voice-retry' } })).status, 409)
  f.store.appendMessage('learner-a', id, { role: 'USER', contentMarkdown: 'A final text question.' })
  const interrupted = f.store.appendMessage('learner-a', id, { role: 'ASSISTANT', contentMarkdown: 'Partial reply.', interrupted: true })
  assert.equal((await f.request(`/conversations/${id}/retry`, { cookie, body: { messageId: interrupted.id, clientTurnId: 'interrupted-retry' } })).status, 409)
})

test('a pending retry blocks competing writes and logout prevents a late successful provider result from saving', async t => {
  let calls = 0; let started; let finish
  const begun = new Promise(resolve => { started = resolve })
  const f = await fixture(t, { textProvider: async () => {
    if (++calls === 1) return 'Original reply.'
    started(); return new Promise(resolve => { finish = resolve })
  } })
  const cookie = await f.login(); const id = await f.open(cookie)
  const original = await f.turn(cookie, id)
  const messageId = original.messages.at(-1).id
  const pending = f.request(`/conversations/${id}/retry`, { cookie, body: { messageId, clientTurnId: 'pending-retry' } })
  await begun
  assert.equal((await f.request(`/conversations/${id}/retry`, { cookie, body: { messageId, clientTurnId: 'competing-retry' } })).status, 409)
  assert.equal((await f.request(`/conversations/${id}/turns`, { cookie, body: { message: 'Competing question.', clientTurnId: 'competing-turn' } })).status, 409)
  assert.equal((await f.request('/conversations', { cookie, body: { questionId: 'q01', newChat: true } })).status, 409)
  assert.equal((await f.request(`/conversations/${id}/feedback`, { cookie, body: { messageId, rating: 'up' } })).status, 409)
  assert.equal((await f.request('/logout', { cookie, body: {} })).status, 200)
  finish('A late reply that must not be saved.')
  assert.equal((await pending).status, 409)
  assert.equal(f.store.listMessages('learner-a', id).at(-1).contentMarkdown, 'Original reply.')
  assert.equal(f.store.getProgress('learner-a').doubtsAsked, 1)
})

test('site question scope applies to lists, usage, feedback and retries', async t => {
  const f = await fixture(t, { env: { CLY_MODE: 'site', CLY_SITE_SECRET: siteSecret, CLY_PUBLIC_ORIGIN: 'https://clymber.example' } })
  const first = await f.siteSession('site-first')
  const id = await f.open(first, 'site-first')
  const original = await f.turn(first, id)
  const messageId = original.messages.at(-1).id
  const second = await f.siteSession('site-second', 'explain', first)
  for (const path of ['/conversations?questionId=site-first', '/usage?questionId=site-first', `/conversations/${id}`]) assert.equal((await f.request(path, { cookie: second })).status, 403)
  assert.equal((await f.request(`/conversations/${id}/feedback`, { cookie: second, body: { messageId, rating: 'up' } })).status, 403)
  assert.equal((await f.request(`/conversations/${id}/retry`, { cookie: second, body: { messageId, clientTurnId: 'out-of-scope' } })).status, 403)
})

test('hint scope never exposes prior explanation previews, bodies, counts, feedback or retry requests', async t => {
  let calls = 0
  const f = await fixture(t, { env: { CLY_MODE: 'site', CLY_SITE_SECRET: siteSecret, CLY_PUBLIC_ORIGIN: 'https://clymber.example' }, textProvider: async (_config, input) => {
    calls++; return input.question.mode === 'hint' ? 'One safe hint.' : 'EXPLANATION_SECRET_ANSWER'
  } })
  const explain = await f.siteSession('same-site-question')
  const id = await f.open(explain, 'same-site-question')
  const original = await f.turn(explain, id, 'ORIGINAL_FULL_SOLUTION_REQUEST')
  const messageId = original.messages.at(-1).id
  const hint = await f.siteSession('same-site-question', 'hint', explain)
  const hidden = (await f.request(`/conversations/${id}`, { cookie: hint })).data
  assert.deepEqual(hidden.messages, []); assert.equal(hidden.retryableMessageId, null)
  assert.deepEqual((await f.request('/conversations?questionId=same-site-question', { cookie: hint })).data.conversations, [])
  assert.equal((await f.request('/usage?questionId=same-site-question', { cookie: hint })).data.usage.tutorMessages, 0)
  assert.equal((await f.request(`/conversations/${id}/feedback`, { cookie: hint, body: { messageId, rating: 'down' } })).status, 404)
  assert.equal((await f.request(`/conversations/${id}/retry`, { cookie: hint, body: { messageId, clientTurnId: 'hidden-retry' } })).status, 409)
  assert.equal(calls, 1)
  const safe = await f.turn(hint, id, 'A hint please.', { mode: 'explain' })
  assert.equal(safe.messages.length, 2)
  assert.ok(safe.messages.every(message => message.hintOnly))
  const list = await f.request('/conversations?questionId=same-site-question', { cookie: hint })
  assert.equal(list.data.conversations[0].preview, 'A hint please.')
  assert.equal(list.data.conversations[0].messageCount, 2)
  assert.doesNotMatch(JSON.stringify(list.data), /SECRET|FULL_SOLUTION/)
  assert.equal((await f.request(`/conversations/${id}/retry`, { cookie: hint, body: { messageId: safe.retryableMessageId, clientTurnId: 'safe-retry' } })).status, 200)
})

test('feedback migration, retry markers and account erasure work with a durable existing database', () => {
  const directory = mkdtempSync(join(tmpdir(), 'cly-ui-controls-'))
  const file = join(directory, 'cly.sqlite')
  let store
  try {
    store = createStore(file)
    store.upsertUser({ id: 'learner', displayName: 'Learner' })
    store.saveQuestion('learner', { id: 'question', topic: 'Algebra', stem: 'Find x.' })
    const conversation = store.openConversation('learner', 'question')
    const result = store.commitTurn('learner', conversation.id, 'first-turn', { userText: 'Explain.', assistantText: 'Original.' })
    const messageId = result.messages.at(-1).id
    store.close(); store = null
    // A pre-upgrade SQLite file has no feedback column or retry table.
    const old = new DatabaseSync(file)
    old.exec('ALTER TABLE cly_messages DROP COLUMN feedback; DROP TABLE cly_reply_retries;')
    old.close()
    store = createStore(file)
    assert.equal(store.listMessages('learner', conversation.id).at(-1).contentMarkdown, 'Original.')
    store.commitReplyRetry('learner', conversation.id, 'saved-retry', messageId, 'Revised.')
    store.setMessageFeedback('learner', conversation.id, messageId, 'up')
    store.close(); store = createStore(file)
    assert.equal(store.listMessages('learner', conversation.id).at(-1).feedback, 'up')
    assert.equal(store.getReplyRetry('learner', conversation.id, 'saved-retry').messageId, messageId)
    store.commitReplyRetry('learner', conversation.id, 'saved-retry', messageId, 'Duplicate must not replace.')
    assert.equal(store.listMessages('learner', conversation.id).at(-1).contentMarkdown, 'Revised.')
    assert.equal(store.getProgress('learner').doubtsAsked, 1)
    assert.equal(store.deleteUserData('learner'), true)
    store.close(); store = null
    const erased = new DatabaseSync(file)
    assert.equal(erased.prepare('SELECT COUNT(*) AS total FROM cly_reply_retries').get().total, 0)
    assert.equal(erased.prepare('SELECT COUNT(*) AS total FROM cly_messages').get().total, 0)
    erased.close()
  } finally { store?.close(); rmSync(directory, { recursive: true, force: true }) }
})
