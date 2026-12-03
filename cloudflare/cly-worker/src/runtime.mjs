import { EventEmitter } from 'node:events'
import { Buffer } from 'node:buffer'
import { normalizeTicketRecord, ticketHash } from '../../../server/voice-tickets.mjs'

/** The DatabaseSync subset server/store.mjs needs, backed by Durable Object SQLite storage. */
export function durableObjectDatabase(storage) {
  const sql = storage?.sql
  if (!sql || typeof sql.exec !== 'function') throw new TypeError('SQLite Durable Object storage is required.')
  const run = (statement, values = []) => {
    const cursor = sql.exec(statement, ...values)
    return { rows: cursor.toArray(), changes: cursor.rowsWritten }
  }
  return {
    exec(statement) {
      // Durable Objects manage these settings themselves and reject the PRAGMAs.
      const text = statement.replace(/PRAGMA\s+(?:foreign_keys|busy_timeout|journal_mode|synchronous)\s*=\s*[^;]*;/gi, '')
      if (text.trim()) run(text)
    },
    prepare(statement) {
      return {
        get: (...values) => run(statement, values).rows[0],
        all: (...values) => run(statement, values).rows,
        run: (...values) => ({ changes: run(statement, values).changes }),
      }
    },
    close() {},
  }
}

/**
 * Voice tickets kept in Durable Object SQLite, so a ticket issued just before the object was
 * evicted still works for the upgrade. Same contract as server/voice-tickets.mjs.
 */
export function durableObjectVoiceTickets(storage) {
  if (!storage?.sql?.exec || typeof storage.transactionSync !== 'function') throw new TypeError('SQLite Durable Object storage is required.')
  const sql = storage.sql
  sql.exec(`CREATE TABLE IF NOT EXISTS cly_voice_tickets (
    ticket_hash TEXT PRIMARY KEY,
    session_hash TEXT NOT NULL,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    payload_json TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS cly_voice_ticket_sessions ON cly_voice_tickets(session_hash);
  CREATE INDEX IF NOT EXISTS cly_voice_ticket_expiry ON cly_voice_tickets(expires_at);`)
  return {
    issue(ticket, record, { now = Date.now() } = {}) {
      const key = ticketHash(ticket)
      if (!key) throw new TypeError('Invalid voice ticket.')
      const value = normalizeTicketRecord(record)
      storage.transactionSync(() => {
        sql.exec('DELETE FROM cly_voice_tickets WHERE expires_at<=? OR session_hash=?', now, value.sessionHash).toArray()
        sql.exec('INSERT INTO cly_voice_tickets(ticket_hash,session_hash,user_id,expires_at,payload_json) VALUES(?,?,?,?,?)',
          key, value.sessionHash, value.userId, value.expiresAt, JSON.stringify(value.payload)).toArray()
      })
    },
    consume(ticket, { sessionHash, userId, now = Date.now() }) {
      const key = ticketHash(ticket)
      if (!key) return null
      const rows = sql.exec(`DELETE FROM cly_voice_tickets
        WHERE ticket_hash=? AND session_hash=? AND user_id=? AND expires_at>?
        RETURNING payload_json`, key, sessionHash, userId, now).toArray()
      return rows.length === 1 ? JSON.parse(rows[0].payload_json) : null
    },
    revokeSession(sessionHash) {
      sql.exec('DELETE FROM cly_voice_tickets WHERE session_hash=?', sessionHash).toArray()
    },
  }
}

/** A Fetch Request presented as the small part of Node's IncomingMessage the API reads. */
export function nodeRequest(request) {
  const url = new URL(request.url)
  return {
    method: request.method,
    url: url.pathname + url.search,
    headers: { ...Object.fromEntries(request.headers.entries()), host: url.host },
    socket: { remoteAddress: request.headers.get('cf-connecting-ip') || 'edge-reviewer' },
    async *[Symbol.asyncIterator]() {
      const reader = request.body?.getReader()
      if (!reader) return
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          yield Buffer.from(value)
        }
      } finally { reader.releaseLock() }
    },
  }
}

/** Collects what the API writes through Node's ServerResponse methods into a Fetch Response. */
export class NodeResponse extends EventEmitter {
  constructor(request) {
    super()
    this.headers = new Headers()
    this.status = 200
    this.writableEnded = false
    this.destroyed = false
    this.body = null
    this.request = request
    this.onAbort = () => { if (!this.writableEnded) { this.destroyed = true; this.emit('close') } }
    request.signal?.addEventListener('abort', this.onAbort, { once: true })
  }
  setHeader(name, value) {
    this.headers.delete(name)
    for (const item of Array.isArray(value) ? value : [value]) this.headers.append(name, String(item))
    return this
  }
  writeHead(status, headers) {
    this.status = status
    if (headers) for (const [name, value] of Object.entries(headers)) this.setHeader(name, value)
    return this
  }
  end(body = null) {
    if (!this.writableEnded) { this.body = body; this.writableEnded = true }
    return this
  }
  toResponse() {
    this.request.signal?.removeEventListener('abort', this.onAbort)
    if (this.writableEnded) return new Response(this.body, { status: this.status, headers: this.headers })
    return Response.json(
      { error: { code: this.destroyed ? 'CANCELLED' : 'INTERNAL_ERROR', message: this.destroyed ? 'This request was cancelled.' : 'Cly could not complete this request.' } },
      { status: this.destroyed ? 499 : 500, headers: { 'cache-control': 'no-store' } },
    )
  }
}

/** Provider fetch through the region relay when it is bound. Redirects are refused. */
export async function providerFetch(url, init = {}, fetcher) {
  const options = { ...init, redirect: 'manual' }
  const response = await (fetcher ? fetcher.fetch(new Request(url, options)) : globalThis.fetch(url, options))
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel()
    throw new Error('Provider redirects are not allowed.')
  }
  return response
}
