import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createStore } from '../server/store.mjs'

const question = { id: 'q-a', topic: 'Linear equations', stem: 'PRIVATE QUESTION BODY', answer: 'PRIVATE ANSWER', resumeRequest: { domain: 'CAT', mockId: 'mock-a', questionNumber: 16 } }

test('dashboard migration preserves existing questions and sessions, and dashboard state survives reopening and account erasure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cly-dashboard-'))
  const file = join(dir, 'store.sqlite')
  let store
  try {
    store = createStore(file)
    store.upsertUser({ id: 'learner-a', displayName: 'Aditi' })
    store.saveQuestion('learner-a', question)
    const oldChat = store.openConversation('learner-a', question.id)
    store.commitTurn('learner-a', oldChat.id, 'old-turn', { userText: 'Why combine terms?', assistantText: 'They share a coefficient.' })
    const oldSession = store.createSession('learner-a', { questionIds: [question.id] })
    const before = store.getProgress('learner-a')
    store.close(); store = null
    // Simulate a 1.3 database without the additive dashboard schema.
    const legacy = new DatabaseSync(file)
    legacy.exec('DROP TABLE cly_dashboard_reply_retries; DROP TABLE cly_dashboard_turn_results; DROP TABLE cly_dashboard_messages; DROP TABLE cly_dashboard_conversations; ALTER TABLE cly_sessions DROP COLUMN dashboard_json;')
    legacy.close()
    store = createStore(file)
    assert.deepEqual(store.getProgress('learner-a'), before)
    assert.deepEqual(store.getSession(oldSession).questionIds, [question.id])
    assert.equal(store.getSession(oldSession).dashboard, undefined)
    assert.equal(store.listMessages('learner-a', oldChat.id).length, 2)
    const dashboardSession = store.createSession('learner-a', { questionIds: [], dashboardContext: { siteProgress: { status: 'not_configured' }, voiceAvailable: false } })
    const chat = store.openDashboardConversation('learner-a')
    assert.deepEqual(chat, { id: chat.id, kind: 'dashboard', questionId: null })
    store.commitDashboardTurn('learner-a', chat.id, 'dashboard-turn', { userText: 'What should I focus on?', assistantText: 'Choose your review topic.' })
    const reply = store.listDashboardMessages('learner-a', chat.id).at(-1)
    store.setDashboardFeedback('learner-a', chat.id, reply.id, 'up')
    store.close(); store = createStore(file)
    assert.deepEqual(store.getProgress('learner-a'), before)
    assert.equal(store.getSession(dashboardSession).dashboard.voiceAvailable, false)
    assert.deepEqual(store.getSession(dashboardSession).questionIds, [])
    assert.equal(store.listDashboardMessages('learner-a', chat.id).at(-1).feedback, 'up')
    store.commitDashboardTurn('learner-a', chat.id, 'dashboard-turn', { userText: 'duplicate', assistantText: 'duplicate' })
    assert.equal(store.listDashboardMessages('learner-a', chat.id).length, 2)
    assert.equal(store.getLastDoubt('learner-a').label, 'Question 16')
    assert.equal(store.deleteUserData('learner-a'), true)
    assert.equal(store.getSession(oldSession), null)
    assert.equal(store.getSession(dashboardSession), null)
    store.upsertUser({ id: 'learner-a', displayName: 'New account' })
    assert.deepEqual(store.listDashboardConversations('learner-a'), [])
    assert.equal(store.getProgress('learner-a').totalQuestions, 0)
  } finally { store?.close(); rmSync(dir, { recursive: true, force: true }) }
})

test('last doubt is the latest real learner question, excluding summary, marking, empty chats and dashboard activity', () => {
  let time = 1000
  const store = createStore(':memory:', { now: () => time })
  try {
    for (const id of ['learner-a', 'learner-b']) store.upsertUser({ id, displayName: id })
    store.saveQuestion('learner-a', question)
    store.saveQuestion('learner-a', { id: 'q-b', topic: 'Geometry', stem: 'Another private question.' })
    const a = store.openConversation('learner-a', question.id)
    store.appendMessage('learner-a', a.id, { role: 'USER', contentMarkdown: 'PRIVATE LEARNER DOUBT', mode: 'VOICE' })
    time = 1100
    store.appendMessage('learner-a', a.id, { role: 'ASSISTANT', contentMarkdown: 'PRIVATE INTERRUPTED ANSWER', mode: 'VOICE', interrupted: true })
    time = 2000
    const b = store.openConversation('learner-a', 'q-b')
    store.commitTurn('learner-a', b.id, 'summary', { userText: 'Summarize my progress.', assistantText: 'Saved progress.', mode: 'SUMMARY' })
    store.setProgress('learner-a', 'q-b', 'understood')
    store.setProgress('learner-a', question.id, 'needs_review')
    store.openConversation('learner-a', question.id, { newChat: true })
    const dashboard = store.openDashboardConversation('learner-a')
    store.commitDashboardTurn('learner-a', dashboard.id, 'dashboard', { userText: 'What should I do next?', assistantText: 'Choose one topic.' })
    const last = store.getLastDoubt('learner-a')
    assert.deepEqual(last, { topic: 'Linear equations', label: 'Question 16', lastActivityAt: new Date(1000).toISOString(), status: 'needs_review', interrupted: true, resume: { kind: 'site', request: question.resumeRequest } })
    assert.doesNotMatch(JSON.stringify(last), /PRIVATE|content|conversation/)
    assert.deepEqual(store.getLastDoubt('learner-a', { mode: 'demo' }).resume, { kind: 'demo', questionId: question.id })
    assert.equal(store.getLastDoubt('learner-b'), null)
    time = 3000
    store.commitTurn('learner-a', b.id, 'new-doubt', { userText: 'Why use this angle?', assistantText: 'Because it is opposite the side.' })
    assert.deepEqual(store.getLastDoubt('learner-a'), { topic: 'Geometry', label: 'Geometry', lastActivityAt: new Date(3000).toISOString(), status: 'understood', interrupted: false, resume: null })
  } finally { store.close() }
})

test('dashboard chat resume follows meaningful activity and preserves newest empty chat and user isolation', () => {
  let time = 1000
  const store = createStore(':memory:', { now: () => time })
  try {
    for (const id of ['learner-a', 'learner-b']) store.upsertUser({ id, displayName: id })
    const a = store.openDashboardConversation('learner-a')
    store.commitDashboardTurn('learner-a', a.id, 'a1', { userText: 'First plan?', assistantText: 'First response.' })
    time = 2000
    const b = store.openDashboardConversation('learner-a', { newChat: true })
    assert.equal(store.openDashboardConversation('learner-a').id, b.id)
    store.commitDashboardTurn('learner-a', b.id, 'b1', { userText: 'Another plan?', assistantText: 'Another response.' })
    time = 3000
    store.commitDashboardTurn('learner-a', a.id, 'a2', { userText: 'Continue the first plan.', assistantText: 'Continue here.' })
    assert.equal(store.openDashboardConversation('learner-a').id, a.id)
    assert.deepEqual(store.listDashboardConversations('learner-a').map(item => item.id), [a.id, b.id])
    assert.equal(store.getDashboardConversation('learner-b', a.id), null)
    assert.throws(() => store.listDashboardMessages('learner-b', a.id))
    assert.equal(store.getDashboardUsage('learner-b').learnerMessages, 0)
  } finally { store.close() }
})
