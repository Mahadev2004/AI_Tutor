import assert from 'node:assert/strict'
import test from 'node:test'
import { connectClyForDashboard, connectClyForQuestion, disconnectCly } from '../integration/nextjs/connect-cly.ts'
import { selectedQuestionMessage } from '../src/components/ai-companion/cly-companion-contract.ts'

const question = (index: number) => ({ domain: 'QA' as const, track: 'foundation', topicSlug: 'rates', questionIndex: index })
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const tick = () => new Promise<void>(resolve => setImmediate(resolve))

// This covers a real browser-side authorization race, not just request shape:
// a question that becomes obsolete while its cookie POST is pending must settle
// before a newer question can replace that cookie.
test('a delayed old session cannot overwrite the newest question session', async () => {
  const original = globalThis.fetch
  const calls: string[] = []
  let resolveFirst: (response: Response) => void = () => {}
  let sessions = 0
  globalThis.fetch = (async (path, init) => {
    if (path === '/api/cly-bridge') {
      const body = JSON.parse(String(init?.body))
      calls.push(`bridge-${body.questionIndex}`)
      return json({ token: `signed-${body.questionIndex}`, questionId: `question-${body.questionIndex}`, mode: body.questionIndex === 1 ? 'hint' : 'explain' })
    }
    calls.push(`session-${++sessions}`)
    if (sessions === 1) return new Promise<Response>(resolve => { resolveFirst = resolve })
    return json({ authenticated: true })
  }) as typeof fetch
  try {
    const abort = new AbortController()
    const first = connectClyForQuestion(question(1), { signal: abort.signal })
    const firstResult = first.catch(error => error)
    await tick()
    const second = connectClyForQuestion(question(2))
    abort.abort()
    await tick()
    assert.deepEqual(calls, ['bridge-1', 'session-1'])
    resolveFirst(json({ authenticated: true }))
    assert.equal((await firstResult).name, 'AbortError')
    const connected = await second
    assert.equal(connected.questionId, 'question-2')
    assert.equal(connected.mode, 'explain')
    assert.deepEqual(calls, ['bridge-1', 'session-1', 'bridge-2', 'session-2'])
  } finally { globalThis.fetch = original }
})

test('an older bridge without a mode keeps the starter interface hint-only', async () => {
  const original = globalThis.fetch
  globalThis.fetch = (async path => path === '/api/cly-bridge'
    ? json({ token: 'signed-old-bridge', questionId: 'question-3' })
    : json({ authenticated: true })) as typeof fetch
  try {
    const connected = await connectClyForQuestion(question(3))
    assert.equal(connected.mode, 'hint')
    assert.equal(connected.questionId, 'question-3')
  } finally { globalThis.fetch = original }
})

test('logout waits for an in-flight cookie exchange and cancels queued question opens', async () => {
  const original = globalThis.fetch
  const calls: string[] = []
  let finish: (response: Response) => void = () => {}
  globalThis.fetch = (async (path) => {
    calls.push(String(path))
    if (path === '/api/cly-bridge') return json({ token: 'signed', questionId: 'q1' })
    if (path === '/api/cly/site/session') return new Promise<Response>(resolve => { finish = resolve })
    return json({ ok: true })
  }) as typeof fetch
  try {
    const opening = connectClyForQuestion(question(1)).catch(error => error)
    await tick()
    const queued = connectClyForQuestion(question(2)).catch(error => error)
    const logout = disconnectCly()
    await tick()
    assert.equal(calls.includes('/api/cly/logout'), false)
    finish(json({ authenticated: true }))
    assert.equal((await opening).name, 'AbortError')
    assert.equal((await queued).name, 'AbortError')
    await logout
    assert.deepEqual(calls, ['/api/cly-bridge', '/api/cly/site/session', '/api/cly/logout'])
  } finally { globalThis.fetch = original }
})

test('selected math is preserved as learner input within request limits', () => {
  const selection = { sourceField: 'QUESTION_PROMPT' as const, startOffset: 0, endOffset: 18, quote: '\\frac{1}{a}+x^2=3' }
  assert.equal(selectedQuestionMessage('Why this step?', selection), 'Why this step?\n\nSelected text from the learner:\n\\frac{1}{a}+x^2=3')
  assert.equal(selectedQuestionMessage('  Explain rates. ', null), 'Explain rates.')
  assert.throws(() => selectedQuestionMessage('x'.repeat(2000), selection), /Shorten/)
  assert.throws(() => selectedQuestionMessage('Explain.', { ...selection, quote: 'x'.repeat(601) }), /shorter/)
  assert.throws(() => selectedQuestionMessage('  ', null), /Write a question/)
})

test('dashboard and question exchanges share one queue in both directions', async () => {
  const original = globalThis.fetch
  try {
    for (const firstKind of ['dashboard', 'question'] as const) {
      const calls: string[] = []
      let finish: (response: Response) => void = () => {}
      let sessions = 0
      globalThis.fetch = (async (path, init) => {
        if (path === '/api/cly-dashboard-bridge') {
          assert.deepEqual(JSON.parse(String(init?.body)), {})
          calls.push('dashboard-bridge')
          return json({ token: 'dashboard-signed', context: 'dashboard', voiceAvailable: true })
        }
        if (path === '/api/cly-bridge') {
          calls.push('question-bridge')
          return json({ token: 'question-signed', questionId: 'current-question', mode: 'hint' })
        }
        calls.push(`session-${++sessions}`)
        if (sessions === 1) return new Promise<Response>(resolve => { finish = resolve })
        return json({ authenticated: true })
      }) as typeof fetch
      const first = (firstKind === 'dashboard' ? connectClyForDashboard() : connectClyForQuestion(question(1))).catch(error => error)
      await tick()
      const next = firstKind === 'dashboard' ? connectClyForQuestion(question(2)) : connectClyForDashboard()
      await tick()
      assert.deepEqual(calls, [`${firstKind}-bridge`, 'session-1'])
      finish(json({ authenticated: true }))
      assert.equal((await first).name, 'AbortError')
      const connected = await next
      if (firstKind === 'dashboard') assert.equal('questionId' in connected && connected.questionId, 'current-question')
      else assert.equal('context' in connected && connected.context, 'dashboard')
      assert.deepEqual(calls, [`${firstKind}-bridge`, 'session-1', `${firstKind === 'dashboard' ? 'question' : 'dashboard'}-bridge`, 'session-2'])
    }
  } finally { globalThis.fetch = original }
})

test('logout waits for dashboard cookie exchange and cancels queued cross-context opens', async () => {
  const original = globalThis.fetch
  const calls: string[] = []
  let finish: (response: Response) => void = () => {}
  globalThis.fetch = (async path => {
    calls.push(String(path))
    if (path === '/api/cly-dashboard-bridge') return json({ token: 'dashboard-signed', context: 'dashboard' })
    if (path === '/api/cly/site/session') return new Promise<Response>(resolve => { finish = resolve })
    return json({ ok: true })
  }) as typeof fetch
  try {
    const opening = connectClyForDashboard().catch(error => error)
    await tick()
    const queuedQuestion = connectClyForQuestion(question(1)).catch(error => error)
    const queuedDashboard = connectClyForDashboard().catch(error => error)
    const logout = disconnectCly()
    await tick()
    assert.deepEqual(calls, ['/api/cly-dashboard-bridge', '/api/cly/site/session'])
    finish(json({ authenticated: true }))
    assert.equal((await opening).name, 'AbortError')
    assert.equal((await queuedQuestion).name, 'AbortError')
    assert.equal((await queuedDashboard).name, 'AbortError')
    await logout
    assert.deepEqual(calls, ['/api/cly-dashboard-bridge', '/api/cly/site/session', '/api/cly/logout'])
  } finally { globalThis.fetch = original }
})

test('dashboard source failure never exchanges an old or question token', async () => {
  const original = globalThis.fetch
  const calls: string[] = []
  globalThis.fetch = (async path => {
    calls.push(String(path))
    return new Response(JSON.stringify({ error: 'The website progress source could not be loaded. Please try again.', code: 'SITE_PROGRESS_UNAVAILABLE' }), { status: 503 })
  }) as typeof fetch
  try {
    await assert.rejects(connectClyForDashboard(), /website progress source could not be loaded/)
    assert.deepEqual(calls, ['/api/cly-dashboard-bridge'])
  } finally { globalThis.fetch = original }
})
