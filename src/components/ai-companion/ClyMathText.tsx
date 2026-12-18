import { createContext, Fragment, useContext, type ReactNode } from 'react'
import { useKatexEngine, useLoadKatex } from './katex-loader'
import { normalizeMathTranscript } from '../../lib/math-transcript.mjs'
import { mathSegments, normalizeLatex, rawMath } from './cly-math-segments'

type Katex = NonNullable<ReturnType<typeof useKatexEngine>>

function renderEquation(katex: Katex | null, value: string, fallback: string, display: boolean, key: string | number) {
  // KaTeX is still loading: show the source briefly; this re-renders when it arrives.
  if (!katex) return <span key={key} className="cly-math-pending" style={{ opacity: 0.6 }}>{fallback}</span>
  try {
    if (value.length > 12_000) throw new Error('Equation is too long.')
    const html = katex.renderToString(normalizeLatex(value), { displayMode: display, throwOnError: true, strict: 'ignore', trust: false, maxExpand: 300, maxSize: 12, output: 'htmlAndMathml' })
    return <span key={key} className={display ? 'cly-math-display' : 'cly-math-inline'} style={{ whiteSpace: 'nowrap', overflowWrap: 'normal', wordBreak: 'normal', ...(display ? { display: 'block', maxWidth: '100%', overflowX: 'auto' } : { display: 'inline-block', maxWidth: '100%', verticalAlign: 'middle', overflowX: 'auto', overflowY: 'hidden' }) }} dangerouslySetInnerHTML={{ __html: html }} />
  } catch {
    // Preserve the source safely if the equation is incomplete or unsupported.
    return <span key={key} className="cly-math-fallback">{fallback}</span>
  }
}

/** Wraps case-insensitive occurrences of `mark` in plain text; used to show what Cly points at. */
function marked(line: string, mark: string | undefined) {
  if (!mark || mark.length < 3) return line
  const parts = line.split(new RegExp(`(${mark.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'i'))
  return parts.length === 1 ? line : parts.map((part, index) => index % 2 ? <mark key={index} data-cly-mark className="rounded bg-indigo-tint px-0.5 text-ink ring-1 ring-indigo/40">{part}</mark> : part)
}

/** Plays a video lesson from a moment (seconds); provided by the lesson page, null elsewhere. */
export const ClyTimeLinkContext = createContext<((seconds: number) => void) | null>(null)
const TIME_LINK = /\[\[t:(\d{1,2}:\d{2}(?::\d{2})?)\]\]/

/** Cly cites lecture moments as [[t:m:ss]]: a button on the lesson page, the plain time anywhere else. */
function timeLinks(line: string, mark: string | undefined, play: ((seconds: number) => void) | null) {
  if (!line.includes('[[t:')) return marked(line, mark)
  return line.split(TIME_LINK).map((part, index) => {
    if (index % 2 === 0) return <Fragment key={index}>{marked(part, mark)}</Fragment>
    const seconds = part.split(':').reduce((total, value) => total * 60 + Number(value), 0)
    return play ? <button key={index} type="button" onClick={() => play(seconds)} className="mx-0.5 inline-flex items-center rounded-full bg-indigo-tint px-2 py-0.5 align-baseline text-[12px] font-semibold text-indigo hover:bg-indigo hover:text-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo" aria-label={`Play the video from ${part}`}>▶ {part}</button> : <Fragment key={index}>{part}</Fragment>
  })
}

/** Symbolic equations with escaped prose and a conservative legacy-text fallback. */
export function ClyMathText({ text, preserveWhitespace = true, lenientMath = false, final = true, mark }: { text: string; preserveWhitespace?: boolean; lenientMath?: boolean; final?: boolean; mark?: string }) {
  const katex = useKatexEngine()
  const play = useContext(ClyTimeLinkContext)
  // Plain prose never downloads KaTeX; the first equation shown does.
  let needed = false
  const equation = (...args: Parameters<typeof renderEquation>) => { needed = true; return renderEquation(...args) }
  const normalized = lenientMath ? normalizeMathTranscript(text, { final }) : text
  const nodes: ReactNode[] = mathSegments(normalized, true).map((token, index) => {
    if (token.kind === 'strong') return <strong key={index}><ClyMathText text={token.value} preserveWhitespace={preserveWhitespace} lenientMath={lenientMath} final={final} mark={mark} /></strong>
    if (token.kind === 'math') return equation(katex, token.value, token.raw, Boolean(token.display), index)
    if (token.kind === 'code') {
      const math = lenientMath && !token.raw.startsWith('```') ? rawMath(token.value) : null
      return math ? equation(katex, math, token.raw, false, index) : <code key={index} className="rounded bg-paper-2 px-1">{token.value}</code>
    }
    return <Fragment key={index}>{token.value.split('\n').map((line, lineIndex) => {
      const math = lenientMath ? rawMath(line) : null
      return <Fragment key={lineIndex}>{lineIndex > 0 ? '\n' : null}{math ? equation(katex, math, line, false, lineIndex) : timeLinks(line.replace(/\\\$/g, '$'), mark, play)}</Fragment>
    })}</Fragment>
  })
  useLoadKatex(needed)
  return <span className={preserveWhitespace ? 'whitespace-pre-wrap' : undefined}>{nodes}</span>
}
