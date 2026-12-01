'use client'
import type { ClyQuestionRequest } from '@/lib/cly-tutor/resolve-cly-question'

/**
 * Call when opening Cly beside an authorized question, and when that question
 * or its answer/review state changes. Both paths must be on the same origin.
 * Tokens are used once, kept only in memory and never put in a URL or storage.
 */
export async function connectClyForQuestion(question: ClyQuestionRequest, { signal }: { signal?: AbortSignal } = {}) {
  const issued = await fetch('/api/cly-bridge', {
    method: 'POST', credentials: 'same-origin', signal,
    headers: { 'content-type': 'application/json' }, body: JSON.stringify(question),
  })
  if (!issued.ok) throw new Error('Cly could not verify this question and profile.')
  const { token, questionId } = await issued.json() as { token: string; questionId: string }
  signal?.throwIfAborted()
  const session = await fetch('/api/cly/site/session', {
    method: 'POST', credentials: 'same-origin', signal,
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }),
  })
  if (!session.ok) throw new Error('Cly could not start the signed-in session.')
  return { questionId, session: await session.json() }
}

/** Call from the host's logout flow before navigating away. */
export async function disconnectCly() {
  await fetch('/api/cly/logout', { method: 'POST', credentials: 'same-origin' })
}
