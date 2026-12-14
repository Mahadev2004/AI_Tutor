import { createHash } from 'node:crypto'

/**
 * Short-lived voice tickets. A ticket is issued by POST /voice-ticket and consumed once by the
 * WebSocket upgrade. Only SHA-256 hashes of tickets and session tokens are kept, so a stored
 * record cannot be replayed. The memory store suits one Node process; the Cloudflare Worker
 * keeps the same records in Durable Object SQLite (cloudflare/cly-worker/src/runtime.mjs).
 */
const TOKEN = /^[A-Za-z0-9_-]{43}$/
const HASH = /^[a-f0-9]{64}$/
const PAYLOAD_KEYS = ['scope', 'userId', 'conversationId', 'expiresAt', 'voice', 'language', 'mode', 'teachingStyle', 'preferenceInputs', 'lessonPosition']

const sha256 = value => createHash('sha256').update(value).digest('hex')

/** Hash of a session token, used to bind a ticket to the session that requested it. */
export function sessionHash(token) {
  if (typeof token !== 'string' || !TOKEN.test(token)) throw new TypeError('Invalid session token.')
  return sha256(token)
}

/** Hash of a ticket, or null when the value cannot be a ticket. */
export function ticketHash(ticket) {
  return typeof ticket === 'string' && TOKEN.test(ticket) ? sha256(ticket) : null
}

/** Validates a ticket record and splits it into indexed fields and the stored payload. */
export function normalizeTicketRecord(record) {
  if (!record || !HASH.test(record.sessionHash || '') || typeof record.userId !== 'string' || !record.userId
    || typeof record.conversationId !== 'string' || !record.conversationId
    || !Number.isSafeInteger(record.expiresAt) || record.expiresAt <= 0
    || Object.hasOwn(record, 'sessionToken') || Object.hasOwn(record, 'ticket')) {
    throw new TypeError('Invalid voice ticket record.')
  }
  const payload = {}
  for (const key of PAYLOAD_KEYS) if (record[key] !== undefined) payload[key] = record[key]
  return { sessionHash: record.sessionHash, userId: record.userId, expiresAt: record.expiresAt, payload }
}

export function createMemoryVoiceTickets() {
  const tickets = new Map()
  return {
    issue(ticket, record, { now = Date.now() } = {}) {
      const key = ticketHash(ticket)
      if (!key) throw new TypeError('Invalid voice ticket.')
      const value = normalizeTicketRecord(record)
      // Expired tickets and earlier unused tickets of the same session are dropped, so a repeated
      // button press cannot grow memory.
      for (const [existing, item] of tickets) if (item.expiresAt <= now || item.sessionHash === value.sessionHash) tickets.delete(existing)
      tickets.set(key, { ...value, payload: structuredClone(value.payload) })
    },
    consume(ticket, { sessionHash: hash, userId, now = Date.now() }) {
      const key = ticketHash(ticket)
      if (!key) return null
      const item = tickets.get(key)
      if (!item || item.expiresAt <= now || item.sessionHash !== hash || item.userId !== userId) return null
      tickets.delete(key)
      return structuredClone(item.payload)
    },
    revokeSession(hash) {
      for (const [key, item] of tickets) if (item.sessionHash === hash) tickets.delete(key)
    },
  }
}
