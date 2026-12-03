import test from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { DatabaseSync } from 'node:sqlite'

// Runs the Cloudflare Worker entry in Node with small stand-ins for the Workers runtime:
// `cloudflare:workers`, Durable Object SQLite storage and the ASSETS binding.
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (specifier === 'cloudflare:workers') return { url: 'data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env } }', shortCircuit: true }
  return next(specifier, context)
}`))

const ORIGIN = 'https://cly.clymber-lab.workers.dev'

function durableStorage() {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys=ON')
  const cursor = (rows, written) => ({ toArray: () => rows, rowsWritten: written })
  return {
    sql: {
      exec(query, ...values) {
        if (!values.length && query.trim().replace(/;\s*$/, '').includes(';')) { db.exec(query); return cursor([], 0) }
        const statement = db.prepare(query)
        if (statement.columns().length) { const rows = statement.all(...values); return cursor(rows, /RETURNING/i.test(query) ? rows.length : 0) }
        return cursor([], Number(statement.run(...values).changes))
      },
    },
    transactionSync(operation) {
      db.exec('BEGIN')
      try { const result = operation(); db.exec('COMMIT'); return result } catch (error) { db.exec('ROLLBACK'); throw error }
    },
  }
}

async function harness({ apiKey = 'AIzaTestKeyNeverSent123', egress } = {}) {
  const worker = await import('../cloudflare/cly-worker/src/worker.mjs')
  const objects = new Map()
  const env = {
    CLY_PUBLIC_ORIGIN: ORIGIN,
    GEMINI_API_KEY: apiKey,
    GEMINI_EGRESS: egress,
    ASSETS: { fetch: async request => new URL(request.url).pathname.endsWith('.pdf') ? new Response('%PDF-test', { status: 200 }) : new Response('<!doctype html><title>Cly</title>', { headers: { 'content-type': 'text/html' } }) },
    REVIEWERS: {
      getByName(name) {
        if (!objects.has(name)) {
          const ctx = { storage: durableStorage(), blockConcurrencyWhile: fn => fn(), waitUntil() {} }
          objects.set(name, new worker.ClyReviewer(ctx, env))
        }
        return objects.get(name)
      },
    },
  }
  let cookies = new Map()
  async function call(path, { method = 'GET', body, origin = ORIGIN, headers = {} } = {}) {
    const init = { method, headers: { ...headers, ...(origin ? { origin } : {}), cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') } }
    if (body !== undefined) { init.body = JSON.stringify(body); init.headers['content-type'] = 'application/json'; init.headers['content-length'] = String(init.body.length) }
    const response = await worker.default.fetch(new Request(ORIGIN + path, init), env)
    for (const value of response.headers.getSetCookie()) {
      const [pair] = value.split(';'); const [name, ...rest] = pair.split('=')
      if (/Max-Age=0/.test(value)) cookies.delete(name); else cookies.set(name, rest.join('='))
    }
    const type = response.headers.get('content-type') || ''
    return { status: response.status, headers: response.headers, data: type.includes('json') ? await response.json() : await response.text() }
  }
  return { worker, env, objects, call, resetCookies: () => { cookies = new Map() }, get lastSession() { return cookies.get('cly_session') } }
}

test('worker health reports the review site without exposing the key', async () => {
  const h = await harness()
  const health = await h.call('/api/cly/health')
  assert.equal(health.status, 200)
  assert.equal(health.data.reviewMode, true)
  assert.equal(health.data.geminiConfigured, true)
  assert.equal(health.data.mode, 'demo')
  assert.doesNotMatch(JSON.stringify(health.data), /AIzaTestKey/)
})

test('review login creates a reviewer, then questions, a conversation and the paper load', async () => {
  const h = await harness()
  assert.deepEqual((await h.call('/api/cly/session')).data, { authenticated: false, mode: 'demo', provider: 'gemini' })
  assert.equal((await h.call('/api/cly/progress')).status, 401)
  const login = await h.call('/api/cly/review/login', { method: 'POST', body: { displayName: 'Abhay' } })
  assert.equal(login.status, 200, JSON.stringify(login.data))
  assert.equal(login.data.profile.displayName, 'Abhay')
  assert.equal(h.objects.size, 1)
  const session = await h.call('/api/cly/session')
  assert.equal(session.data.authenticated, true)
  const questions = await h.call('/api/cly/questions')
  assert.equal(questions.data.questions.length, 83)
  assert.equal(questions.data.banks.length, 2)
  const opened = await h.call('/api/cly/conversations', { method: 'POST', body: { questionId: 'q01' } })
  assert.equal(opened.status, 200, JSON.stringify(opened.data))
  const pdf = await h.call('/api/cly/papers/cat2025-slot1-full/source')
  assert.equal(pdf.status, 200)
  assert.equal(pdf.headers.get('content-type'), 'application/pdf')
  const logout = await h.call('/api/cly/logout', { method: 'POST' })
  assert.equal(logout.status, 200)
  assert.equal((await h.call('/api/cly/session')).data.authenticated, false)
})

test('worker rejects other hosts, foreign origins and the local demo login', async () => {
  const h = await harness()
  const foreign = await h.call('/api/cly/review/login', { method: 'POST', body: { displayName: 'X' }, origin: 'https://evil.example' })
  assert.equal(foreign.status, 403)
  await h.call('/api/cly/review/login', { method: 'POST', body: { displayName: 'Abhay' } })
  const demo = await h.call('/api/cly/demo/login', { method: 'POST', body: { profileId: 'learner-a' } })
  assert.equal(demo.status, 404)
  const wrongHost = await h.worker.default.fetch(new Request('https://other.example/api/cly/health'), h.env)
  assert.equal(wrongHost.status, 403)
})

test('typed doubts use Gemini through the region relay when it is bound', async () => {
  const seen = []
  const egress = { fetch: async request => { seen.push(new URL(request.url).hostname); return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ answer: 'Use d = b − c.' }) }] } }] }) } }
  const h = await harness({ egress })
  await h.call('/api/cly/review/login', { method: 'POST', body: { displayName: 'Abhay' } })
  const opened = await h.call('/api/cly/conversations', { method: 'POST', body: { questionId: 'q01' } })
  const id = opened.data.conversation.id
  const reply = await h.call(`/api/cly/conversations/${id}/turns`, { method: 'POST', body: { message: 'Why combine b and c?', clientTurnId: 'turn-1' } })
  assert.equal(reply.status, 200, JSON.stringify(reply.data))
  assert.deepEqual(seen, ['generativelanguage.googleapis.com'])
})

test('voice tickets persist in Durable Object storage and are single use', async () => {
  const { durableObjectVoiceTickets } = await import('../cloudflare/cly-worker/src/runtime.mjs')
  const { sessionHash } = await import('../server/voice-tickets.mjs')
  const tickets = durableObjectVoiceTickets(durableStorage())
  const token = 'a'.repeat(43); const ticket = 'b'.repeat(43)
  const record = { sessionHash: sessionHash(token), userId: 'reviewer', conversationId: 'c1', expiresAt: Date.now() + 30000, voice: 'Charon' }
  tickets.issue(ticket, record)
  assert.equal(tickets.consume(ticket, { sessionHash: sessionHash('c'.repeat(43)), userId: 'reviewer' }), null)
  assert.deepEqual(tickets.consume(ticket, { sessionHash: sessionHash(token), userId: 'reviewer' }), { userId: 'reviewer', conversationId: 'c1', expiresAt: record.expiresAt, voice: 'Charon' })
  assert.equal(tickets.consume(ticket, { sessionHash: sessionHash(token), userId: 'reviewer' }), null)
})

class FakeSocket extends EventTarget {
  constructor() { super(); this.sent = []; this.closed = null; this.accepted = false }
  accept() { this.accepted = true }
  send(data) { this.sent.push(data) }
  close(code, reason) { if (!this.closed) { this.closed = { code, reason }; this.peer?.dispatchEvent(Object.assign(new Event('close'), { code, reason })) } }
}

test('voice upgrade opens the Gemini Live socket through the region relay', async () => {
  // Node's Response rejects status 101; the Workers runtime allows it for WebSocket upgrades.
  const NativeResponse = globalThis.Response
  globalThis.Response = class extends NativeResponse {
    constructor(body, init = {}) { if (init.status === 101) { super(body, { ...init, status: 200 }); Object.defineProperty(this, 'status', { value: 101 }); this.webSocket = init.webSocket } else super(body, init) }
    static json(...args) { return NativeResponse.json(...args) }
  }
  globalThis.WebSocketPair = function () { const a = new FakeSocket(); const b = new FakeSocket(); a.peer = b; b.peer = a; return { 0: a, 1: b } }
  const upstream = new FakeSocket()
  const requests = []
  const egress = { fetch: async request => { requests.push({ host: new URL(request.url).hostname, upgrade: request.headers.get('upgrade') }); return { status: 101, webSocket: upstream, body: null } } }
  const h = await harness({ egress })
  await h.call('/api/cly/review/login', { method: 'POST', body: { displayName: 'Abhay' } })
  const opened = await h.call('/api/cly/conversations', { method: 'POST', body: { questionId: 'q01' } })
  const ticket = await h.call(`/api/cly/conversations/${opened.data.conversation.id}/voice-ticket`, { method: 'POST', body: {} })
  assert.equal(ticket.status, 200, JSON.stringify(ticket.data))
  const reviewer = [...h.objects.keys()][0]
  const upgrade = await h.worker.default.fetch(new Request(`${ORIGIN}${ticket.data.wsPath}`, { headers: { upgrade: 'websocket', origin: ORIGIN, cookie: `cly_reviewer=${reviewer}; cly_session=${(await sessionCookieOf(h))}` } }), h.env)
  assert.equal(upgrade.status, 101)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.deepEqual(requests, [{ host: 'generativelanguage.googleapis.com', upgrade: 'websocket' }])
  assert.equal(upstream.accepted, true)
  assert.match(String(upstream.sent[0]), /"setup"/)
  upstream.close(1000, 'done')
  delete globalThis.WebSocketPair
  globalThis.Response = NativeResponse
})

async function sessionCookieOf(h) { return h.lastSession }
