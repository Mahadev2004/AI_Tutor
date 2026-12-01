import 'server-only'
import { createHash } from 'node:crypto'

// These imports exist in the user's Cly source export. Their transitive auth,
// database and content-bank dependencies exist only in the full Clymber app.
import { openAiCompanionConversation, resolveQaAiCompanionContext } from '@/lib/ai-companion/server'
import { resolveCatAiCompanionContext } from '@/lib/ai-companion/cat-context'
import { buildAiCompanionProviderEvidencePacket } from '@/lib/ai-companion/evidence-packet'
import { aiCompanionModeSeesAnswer, resolveAiCompanionTurnMode } from '@/lib/ai-companion/modes'

type HostUser = Parameters<typeof openAiCompanionConversation>[0]['user']
export type ClyQuestionRequest =
  | { domain: 'QA'; track: string; topicSlug: string; questionIndex: number }
  | { domain: 'CAT'; mockId: string; questionNumber: number }

export type ClyBridgeQuestion = {
  id: string
  topic: string
  stem: string
  mode: 'hint' | 'explain'
  answer?: string
  solution_steps?: string[]
}

/** Treat browser input only as a locator; never accept its answer or identity. */
export function parseQuestionRequest(value: unknown): ClyQuestionRequest | null {
  if (!value || typeof value !== 'object') return null
  const object = value as Record<string, unknown>
  const short = (text: unknown, max: number): text is string => typeof text === 'string' && text.length > 0 && text.length <= max && !/[\u0000-\u001f]/.test(text)
  if (object.domain === 'QA' && short(object.track, 64) && short(object.topicSlug, 128)
    && Number.isInteger(object.questionIndex) && Number(object.questionIndex) >= 0 && Number(object.questionIndex) <= 10_000) {
    return { domain: 'QA', track: object.track, topicSlug: object.topicSlug, questionIndex: Number(object.questionIndex) }
  }
  if (object.domain === 'CAT' && short(object.mockId, 128)
    && Number.isInteger(object.questionNumber) && Number(object.questionNumber) >= 1 && Number(object.questionNumber) <= 100) {
    return { domain: 'CAT', mockId: object.mockId, questionNumber: Number(object.questionNumber) }
  }
  return null
}

function checkedText(value: string, maximum: number): string {
  if (!value.trim() || value.length > maximum) throw new Error('This question needs a larger reviewed adapter.')
  return value
}

/**
 * This concrete adapter covers QA and submitted CAT review questions. It
 * preserves the original host's availability, entitlement and answer rules.
 * Add VARC/DILR only with their own authoritative source resolver and tests.
 */
export async function resolveClyBridgeQuestion(user: HostUser, request: ClyQuestionRequest): Promise<ClyBridgeQuestion> {
  if (!user.id) throw new Error('Login required.')
  // Preserve the host's access checks. Opening a conversation is already the
  // normal Cly entry point; it does not consume a model-generation allowance.
  await openAiCompanionConversation({ user, request })
  const context = request.domain === 'QA'
    ? await resolveQaAiCompanionContext({ userId: user.id, request })
    : await resolveCatAiCompanionContext({ userId: user.id, mockId: request.mockId, questionNumber: request.questionNumber })
  if (!context || context.phase === 'UNAVAILABLE') throw new Error('This question is unavailable.')
  if (context.domain === 'CAT' && context.section !== 'QA') {
    throw new Error('This pilot adapter currently supports CAT Quantitative Ability.')
  }
  const turnMode = resolveAiCompanionTurnMode({
    domain: context.domain, phase: context.phase, intent: 'ASK',
    hasAnswerKey: Boolean(context.answerKey),
    missIsFinal: context.domain === 'QA' ? context.missIsFinal : false,
  })
  const evidence = buildAiCompanionProviderEvidencePacket(context, turnMode)
  if (evidence.figureAssetPath) {
    // Do not silently omit a geometry figure and let the tutor invent it.
    throw new Error('This pilot adapter needs a reviewed text description for this figure question.')
  }
  const lines = [evidence.prompt]
  if (evidence.options.length) lines.push('Options:\n' + evidence.options.map((option) => `${option.key}. ${option.text}`).join('\n'))
  if (evidence.passage) lines.push(`Passage:\n${evidence.passage}`)
  if (evidence.caselet) lines.push(`Caselet:\n${evidence.caselet}`)
  if (evidence.directions) lines.push(`Directions:\n${evidence.directions}`)
  if (evidence.firstHint) lines.push(`Authored hint:\n${evidence.firstHint}`)
  if (evidence.learnerAnswer) lines.push(`Student's recorded answer:\n${evidence.learnerAnswer}`)
  if (evidence.verdict) lines.push(`Server-checked verdict: ${evidence.verdict}.`)
  const mode = aiCompanionModeSeesAnswer(turnMode) ? 'explain' : 'hint'
  // Bind reference to this attempt/version/mode. Old reviewed material must
  // not become a hidden key for a new attempt with only hint access.
  const id = 'site-' + createHash('sha256').update(JSON.stringify([
    context.contentUnitId, context.attemptId, context.contentFingerprint, mode,
  ])).digest('hex').slice(0, 40)
  const question: ClyBridgeQuestion = {
    id,
    topic: context.label?.subtopic || context.label?.topic || 'Quantitative Ability',
    stem: checkedText(lines.join('\n\n'), 12_000),
    mode,
  }
  if (mode === 'explain' && evidence.canonicalAnswer) {
    question.answer = checkedText(evidence.canonicalAnswer, 2_000)
    if (evidence.solution) {
      // This package's validated reference list has a 2,000-character item
      // limit. Split at paragraphs, never silently truncate solution text.
      const paragraphs = evidence.solution.split(/\n\s*\n/).filter(Boolean)
      if (paragraphs.length > 24 || paragraphs.some((paragraph) => paragraph.length > 2_000)) {
        throw new Error('This solution needs reviewed step segmentation before integration.')
      }
      question.solution_steps = paragraphs
    }
  }
  return question
}
