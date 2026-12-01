'use client'
import type { ClyQuestionRequest } from '@/lib/cly-tutor/resolve-cly-question'

// The browser has one same-origin tutor session cookie. Serialize exchanges so
// an old question cannot finish after a new one and replace its authorization.
let pendingExchange: Promise<void> = Promise.resolve()
let revision = 0
const superseded = () => new DOMException('A newer Cly question replaced this request.', 'AbortError')

/** Call when opening Cly and whenever the question or review state changes. */
export function connectClyForQuestion(question: ClyQuestionRequest, { signal }: { signal?: AbortSignal } = {}) {
  const current = ++revision
  const checkCurrent = () => { signal?.throwIfAborted(); if (current !== revision) throw superseded() }
  const exchange = pendingExchange.then(async () => {
    checkCurrent()
    const issued = await fetch('/api/cly-bridge', {
      method: 'POST', credentials: 'same-origin', signal,
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(question),
    })
    if (!issued.ok) throw new Error('Cly could not verify this question and profile.')
    const { token, questionId, mode: issuedMode } = await issued.json() as { token: string; questionId: string; mode?: unknown }
    // The bridge supplies the mode for matching starter copy. The signed
    // server context remains authoritative for answer access. An older bridge
    // that omits mode gets the conservative hint interface.
    const mode: 'hint' | 'explain' = issuedMode === 'explain' ? 'explain' : 'hint'
    checkCurrent()
    // Once this cookie-changing request starts, let its response settle before
    // the next exchange. Aborting only the caller must not reorder cookies.
    const session = await fetch('/api/cly/site/session', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }),
    })
    if (!session.ok) throw new Error('Cly could not start the signed-in session.')
    const result = await session.json()
    checkCurrent()
    return { questionId, mode, session: result }
  })
  pendingExchange = exchange.then(() => undefined, () => undefined)
  return exchange
}

/** Call from the host logout flow before navigating away. */
export function disconnectCly() {
  ++revision
  const logout = pendingExchange.then(async () => {
    const response = await fetch('/api/cly/logout', { method: 'POST', credentials: 'same-origin' })
    if (!response.ok) throw new Error('Cly could not finish signing out. Please retry.')
  })
  pendingExchange = logout.then(() => undefined, () => undefined)
  return logout
}
