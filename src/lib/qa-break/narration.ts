/**
 * Break the question, narrated (AI_Tutor testing site, 18 Dec 2026): after the check, the student
 * picks the part that felt tricky and a voice explains it while that part's drawing builds in step.
 *
 * The script comes from the client's own data, so no model writes it: a part's `say` line is spoken
 * while the pieces that part brings into the drawing appear one by one, then its formulas, then its
 * `why` line while the lines the working adds are drawn in, and the asked area flashes at the end.
 */
import { mathSegments } from '@/components/ai-companion/cly-math-segments'
import type { DrawingPiece, QuestionDrawing } from './drawing-types'

/** A formula from the question's concept note: its name, the formula, and a small example with other numbers. */
export type QaConcept = { name: string; tex: string; example?: string }
export type QaPart = { id: string; text: string; say: string; nudge?: string; formulas?: string[]; concepts?: QaConcept[]; needed?: boolean; why: string }
export type QaQuestion = {
  id: string; area: string; subtopic?: string; skill?: string; move?: string
  type: 'MCQ' | 'TITA' | string; prompt: string; options: Array<{ id: string; text: string }>; answer: string
  breakdown: { ask: string; parts: QaPart[] }
  working: Array<{ kind: string; tex?: string; text?: string; before?: string; after?: string }>
  finalAnswer: string | null
  drawing: QuestionDrawing
}

/** One spoken line: its caption (with maths), the words the voice says, and the pieces drawn in while it is said. */
export type Beat = { caption: string; say: string; reveal: DrawingPiece[]; flash?: boolean }

// From the client's session-player.ts (texToWords), so the voice reads maths as their screen readers do.
const TEX_WORDS: Array<[RegExp, string]> = [
  [/\\(?:left|right|displaystyle|limits)\b/g, ''],
  [/\\[,;:! ]|\\quad|\\qquad/g, ' '],
  // Only a brace that belongs to the degree sign goes: "\frac{\theta}{360^\circ}" keeps its own.
  [/\^\{\\circ\}|\^\\circ/g, ' degrees '],
  [/\\times|\\cdot(?!s)/g, ' times '],
  [/\\div/g, ' divided by '],
  [/\\pm/g, ' plus or minus '],
  [/\\(?:leq?|leqslant)\b/g, ' less than or equal to '],
  [/\\(?:geq?|geqslant)\b/g, ' greater than or equal to '],
  [/\\(?:neq?)\b/g, ' not equal to '],
  [/\\lt\b/g, ' less than '],
  [/\\gt\b/g, ' greater than '],
  [/\\(?:ldots|cdots|dots)\b/g, ' and so on '],
  [/\\infty\b/g, ' infinity '],
  [/\\%/g, ' percent '],
  [/\\angle\b/g, ' angle '],
  [/\\triangle\b/g, ' triangle '],
]

/** One stretch of TeX in plain words: "x^2 + \frac{1}{2}" reads "x squared plus 1 over 2". */
export function texToWords(tex: string): string {
  let text = tex
  for (const [pattern, words] of TEX_WORDS) text = text.replace(pattern, words)
  for (let pass = 0; pass < 4; pass += 1) {
    text = text
      .replace(/\\(?:text|mathrm|textbf|mathbf|operatorname)\{([^{}]*)\}/g, ' $1 ')
      .replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, ' $1 over $2 ')
      .replace(/\\sqrt\[([^\]]*)\]\{([^{}]*)\}/g, ' root $1 of $2 ')
      .replace(/\\sqrt\{([^{}]*)\}/g, ' square root of $1 ')
      .replace(/\\binom\{([^{}]*)\}\{([^{}]*)\}/g, ' $1 choose $2 ')
      .replace(/\^\{2\}|\^2(?!\d)/g, ' squared ')
      .replace(/\^\{3\}|\^3(?!\d)/g, ' cubed ')
      .replace(/\^\{([^{}]*)\}/g, ' to the power $1 ')
      .replace(/_\{([^{}]*)\}/g, ' $1 ')
  }
  text = text
    .replace(/\|([^|]+)\|/g, ' the modulus of $1 ')
    .replace(/(\w)!/g, '$1 factorial')
    .replace(/\^(\w)/g, ' to the power $1 ')
    .replace(/_(\w)/g, ' $1 ')
    .replace(/\\([a-zA-Z]+)/g, ' $1 ')
    .replace(/[{}\\]/g, ' ')
    .replace(/\s*=\s*/g, ' equals ')
    .replace(/\s*<\s*/g, ' less than ')
    .replace(/\s*>\s*/g, ' greater than ')
    .replace(/\s*\+\s*/g, ' plus ')
    .replace(/(\S)\s*-\s*(?=\S)/g, '$1 minus ')
    .replace(/^\s*-\s*/, 'minus ')
    .replace(/%/g, ' percent ')
  return text.replace(/\s+/g, ' ').trim()
}

/** Text with its maths in words, for the voice. */
export function speakable(text: string): string {
  return mathSegments(text)
    .map(segment => (segment.kind === 'math' ? ` ${texToWords(segment.value)} ` : segment.value))
    .join('')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:?!)])/g, '$1')
    .trim()
}

/**
 * The pieces a part brings into the drawing: its own, minus the goal and minus any an earlier part
 * already gave (those stay on, faded, as context). Given pieces and the lines the working adds are
 * kept apart, so the working lines arrive with the explanation, not with the facts.
 */
export function partPieces(drawing: QuestionDrawing, parts: QaPart[], partId: string) {
  const earlier = new Set(parts.slice(0, Math.max(0, parts.findIndex(part => part.id === partId))).map(part => part.id))
  const own = drawing.pieces.filter(piece => !piece.goal && piece.parts?.includes(partId) && !piece.parts.some(id => earlier.has(id)))
  return { given: own.filter(piece => !piece.added), added: own.filter(piece => piece.added) }
}

/**
 * The narration of one part. Before the student has answered it explains the part without solving it:
 * its facts, the question to ask about them, and the concept it carries with an example in other
 * numbers. Once answered: its facts, its formulas, then why it matters here, with the goal flashed last.
 */
export function partBeats(question: QaQuestion, partId: string, answered = true): Beat[] {
  const part = question.breakdown.parts.find(item => item.id === partId)
  if (!part) return []
  const { given, added } = partPieces(question.drawing, question.breakdown.parts, partId)
  const beats: Beat[] = [{ caption: part.say, say: speakable(part.say), reveal: given }]
  if (!answered) {
    if (part.nudge) beats.push({ caption: `Ask yourself: ${part.nudge}`, say: speakable(`Ask yourself: ${part.nudge}`), reveal: [] })
    for (const concept of part.concepts ?? []) {
      const line = `This part uses ${concept.name.replace(/^(A|An|The) /, article => article.toLowerCase())}: $${concept.tex}$.`
      beats.push({ caption: line, say: speakable(line), reveal: [] })
      if (concept.example) beats.push({ caption: `For example, ${concept.example}`, say: speakable(`For example, ${concept.example}`), reveal: [] })
    }
    const close = 'Now use this part on the question, keeping in mind what it asks.'
    beats.push({ caption: close, say: close, reveal: [], flash: true })
    return beats
  }
  if (part.formulas?.length) {
    // Formula names start a card ("A triangle cut at the centroid"); mid-sentence their article is small.
    const names = part.formulas.map(name => name.replace(/^(A|An|The) /, article => article.toLowerCase()))
    const named = `This part needs ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]}.`
    beats.push({ caption: named, say: named, reveal: [] })
  }
  beats.push({ caption: part.why, say: speakable(part.why), reveal: added, flash: true })
  return beats
}

/** How long a line takes to say at this rate, in seconds; the browser voice's timing is a guess at best. */
export const sayingTime = (text: string, rate = 1) => Math.max(1.2, text.length * 0.068) / rate

/** Which of a beat's pieces are drawn once this share (0 to 1) of its line has been said. */
export function piecesAt(beat: Beat, share: number): DrawingPiece[] {
  if (!beat.reveal.length) return []
  const count = Math.min(beat.reveal.length, Math.floor(Math.max(0, share) * beat.reveal.length) + 1)
  return beat.reveal.slice(0, count)
}
