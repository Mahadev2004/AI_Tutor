import type { MathSnippet } from './math-types'
export type Provider = 'gemini' | 'mock'
export type Health = { ok: boolean; version: string; mode: 'demo' | 'site'; provider: Provider; keyConfigured: boolean; textModel: string; liveModel: string; voices: string[]; voiceName: string }
export type Session = { authenticated: boolean; mode: 'demo' | 'site'; provider: Provider; profile?: { id: string; displayName: string } }
export type PaperSection = 'QA' | 'VARC' | 'DILR'
export type TestBank = { id: string; title: string; description: string; sections: PaperSection[]; questionCount: number; reviewNeeded: number; sourceDocumentId?: string; sourcePageCount?: number }
export type Question = {
  id: string; topic: string; stem: string; displayNumber?: number; slot?: number
  mode?: 'hint' | 'explain'
  bankId?: string; section?: PaperSection; questionType?: 'MCQ' | 'TITA'
  context?: string; contextTitle?: string; options?: Array<{ label: string; text: string }>
  sourceDocumentId?: string; sourcePages?: number[]; referenceStatus?: 'reviewed' | 'key_only' | 'needs_review'
}
export type Message = { id: string; role: 'USER' | 'ASSISTANT'; contentMarkdown: string; mode: 'TEXT' | 'VOICE' | 'SUMMARY'; createdAt: string; interrupted?: boolean; math?: MathSnippet[]; feedback?: 'up' | 'down' | null }
export type ProgressStatus = 'not_started' | 'in_progress' | 'understood' | 'needs_review'
export type Progress = { totalQuestions: number; discussed: number; understood: number; needsReview: number; doubtsAsked: number; items: Array<{ questionId: string; topic: string; status: ProgressStatus; doubtsAsked: number; lastActivityAt: string | null }>; summary: string }
export type ConversationResult = { conversation: { id: string; questionId: string }; messages: Message[]; progress: Progress; retryableMessageId?: string | null }
export type PastConversation = { id: string; questionId: string; createdAt: string; updatedAt: string; preview: string; messageCount: number }
export type QuestionUsage = { scope: 'question'; questionId: string; conversations: number; learnerMessages: number; tutorMessages: number; textReplies: number; voiceReplies: number }
export class ClyApiError extends Error {
  code: string
  status: number
  constructor(message: string, code = 'REQUEST_FAILED', status = 0) {
    super(message)
    this.name = 'ClyApiError'
    this.code = code
    this.status = status
  }
}
export async function api<T>(path: string, options: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const response = await fetch(`/api/cly${path}`, {
    method: options.method ?? 'GET', credentials: 'same-origin', signal: options.signal,
    headers: options.body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })
  const data = await response.json().catch(() => null) as Record<string, unknown> | null
  if (!response.ok) {
    const detail = data?.error && typeof data.error === 'object' ? data.error as Record<string, unknown> : data
    throw new ClyApiError(typeof detail?.message === 'string' ? detail.message : typeof data?.error === 'string' ? data.error : 'Cly could not complete that request. Please try again.', typeof detail?.code === 'string' ? detail.code : 'REQUEST_FAILED', response.status)
  }
  if (!data) throw new ClyApiError('Cly returned an unreadable response. Please try again.', 'INVALID_RESPONSE')
  return data as T
}
export const errorMessage = (error: unknown): string => error instanceof ClyApiError ? error.message : 'The connection failed. Check that the local Cly server is running, then try again.'
export const newTurnId = (): string => crypto.randomUUID()
