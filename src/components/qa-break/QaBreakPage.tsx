import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import sample from '@/data/qa-break/sample.json'
import { ClyMathText } from '@/components/ai-companion/ClyMathText'
import type { DrawingPiece } from '@/lib/qa-break/drawing-types'
import { partBeats, piecesAt, sayingTime, type Beat, type QaQuestion } from '@/lib/qa-break/narration'
import { QuestionDrawingView } from './QuestionDrawingView'

/**
 * QA Revision, "Break the question" with a voice that draws (testing site, 18 Dec 2026). A sample
 * of the client's questions: pick a part to hear it explained (before solving, without the answer;
 * after the check, how it is used) and listen while its drawing builds. The voice is the browser's for now; Cly's own voice is the next step.
 */
const QUESTIONS = sample.questions as unknown as QaQuestion[]
const AREAS: Record<string, string> = { geometry: 'Geometry', algebra: 'Algebra', 'number-system-modern-maths': 'Number system' }
// The client's part colours: lilac, sky, rose, peach (no mint: green means right after the check).
const TINTS = ['#DFD8FF', '#D6ECFB', '#FBD9E4', '#FCE3CF']
const ASK_TINT = '#FBEFBF'
// The client's drawing reads its colours as whole colours (var(--ink)); this site keeps them as bare
// channels for Tailwind (--ink: 32 32 37), which a drawing reads as black. So the drawing's box gets
// whole-colour copies (the light theme is the only one), and the colours this theme lacks.
const DRAWING_VARS = {
  '--paper': 'rgb(255 255 255)', '--paper-2': 'rgb(247 247 251)', '--ink': 'rgb(32 32 37)', '--ink-2': 'rgb(75 76 85)',
  '--indigo': 'rgb(80 54 255)', '--indigo-ink': 'rgb(64 40 215)', '--line-2': 'rgb(221 221 225)', '--line-3': 'rgb(190 190 198)',
  '--muted': 'rgb(119 119 129)', '--butter': ASK_TINT,
} as CSSProperties

export default function QaBreakPage() {
  const [index, setIndex] = useState(0)
  const question = QUESTIONS[index]
  return <div className="qa-break">
    <section aria-label="QA Revision" className="mb-5 rounded-2xl border border-line bg-paper p-4">
      <h2 className="font-semibold">QA Revision · Break the question</h2>
      <p className="mt-1 text-sm leading-6 text-ink-muted">Read the question in its parts. If a part does not make sense, pick it: a voice explains it while its drawing builds, before you solve. After you check, a part explains how it is used. A sample of {QUESTIONS.length} questions from the client's QA Revision; the voice is your browser's for now.</p>
      <label className="mt-3 block text-xs text-ink-muted">Question
        <select aria-label="Question" value={index} onChange={event => setIndex(Number(event.target.value))} className="mt-1 block w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink">
          {QUESTIONS.map((item, at) => <option key={item.id} value={at}>{AREAS[item.area] ?? item.area} · {item.subtopic ?? item.id} ({item.id.replace('#', ' Q')})</option>)}
        </select>
      </label>
    </section>
    <QaQuestionView key={question.id} question={question} />
  </div>
}

/** The prompt cut into the parts' words (in their colours) and what it asks, when each is found in it. */
function promptPieces(question: QaQuestion) {
  const marks = [...question.breakdown.parts.map((part, at) => ({ text: part.text, tint: TINTS[at % TINTS.length] })), { text: question.breakdown.ask, tint: ASK_TINT }]
  const found = marks.map(mark => ({ ...mark, at: question.prompt.indexOf(mark.text) })).filter(mark => mark.at >= 0).sort((a, b) => a.at - b.at)
  const pieces: Array<{ text: string; tint?: string }> = []
  let cursor = 0
  for (const mark of found) {
    if (mark.at < cursor) continue
    if (mark.at > cursor) pieces.push({ text: question.prompt.slice(cursor, mark.at) })
    pieces.push({ text: mark.text, tint: mark.tint }); cursor = mark.at + mark.text.length
  }
  if (cursor < question.prompt.length) pieces.push({ text: question.prompt.slice(cursor) })
  return pieces
}

const sameAnswer = (given: string, answer: string) => given.trim().toUpperCase() === answer.trim().toUpperCase() || (given.trim() !== '' && Number(given) === Number(answer))

function QaQuestionView({ question }: { question: QaQuestion }) {
  const [chosen, setChosen] = useState('')
  const [checked, setChecked] = useState(false)
  const [part, setPart] = useState<string | null>(null)
  const parts = question.breakdown.parts
  const right = checked && sameAnswer(chosen, question.answer)
  const tints = useMemo(() => Object.fromEntries(parts.map((item, at) => [item.id, TINTS[at % TINTS.length]])), [parts])
  const beats = useMemo(() => (part ? partBeats(question, part, checked) : []), [question, part, checked])
  const narration = useNarration(beats)
  const partIndex = part ? parts.findIndex(item => item.id === part) : -1
  const prompt = useMemo(() => promptPieces(question), [question])

  return <section aria-label="Question" className="rounded-[20px] border border-line bg-paper p-5 shadow-sm sm:p-7">
    <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-ink-muted">{AREAS[question.area] ?? question.area}{question.skill ? ` · ${question.skill}` : ''}</p>
    <p className="mt-3 text-base leading-8">{prompt.map((piece, at) => <span key={at} style={piece.tint ? { background: piece.tint, borderRadius: 6, padding: '2px 4px', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' } : undefined}><ClyMathText text={piece.text} /></span>)}</p>

    {question.type === 'MCQ' && question.options.length ? <div role="radiogroup" aria-label="Options" className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
      {question.options.map(option => {
        const state = checked && option.id === question.answer ? 'border-emerald-500 bg-emerald-50' : checked && option.id === chosen ? 'border-rose-400 bg-rose-50' : chosen === option.id ? 'border-indigo bg-indigo-tint' : 'border-line'
        return <button key={option.id} type="button" role="radio" aria-checked={chosen === option.id} disabled={checked} onClick={() => setChosen(option.id)} className={`flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm ${state}`}><span className="grid size-7 shrink-0 place-items-center rounded-full bg-paper-2 text-xs font-bold">{option.id}</span><ClyMathText text={option.text} /></button>
      })}
    </div> : <label className="mt-4 block text-sm">Your answer<input value={chosen} disabled={checked} onChange={event => setChosen(event.target.value)} inputMode="decimal" className="mt-1 block w-full max-w-xs rounded-xl border border-line bg-paper px-3 py-2" /></label>}

    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button type="button" disabled={!chosen.trim() || checked} onClick={() => { setChecked(true); setPart(null) }} className="rounded-xl bg-indigo px-5 py-2.5 text-sm font-semibold text-paper disabled:opacity-40">Check</button>
      {checked ? <p role="status" className="text-sm font-semibold">{right ? 'Right.' : `Not quite. The answer is ${question.type === 'MCQ' ? `option ${question.answer}` : question.answer}.`}</p> : null}
    </div>

    <div className="mt-6 grid gap-3 sm:grid-cols-2">
      {parts.map((item, at) => <article key={item.id} className="rounded-2xl p-4 text-sm leading-6" style={{ background: TINTS[at % TINTS.length] }}>
        <h3 className="text-xs font-bold">Part {String.fromCharCode(65 + at)}</h3>
        <p className="mt-1"><ClyMathText text={item.say} /></p>
        {item.nudge ? <p className="mt-2 text-ink-2"><ClyMathText text={item.nudge} /></p> : null}
        {checked ? <div className="mt-3 border-t border-dashed border-ink/20 pt-2">{item.formulas?.length ? <p className="mb-1 inline-block rounded-md bg-paper px-2 py-0.5 text-xs font-semibold">{item.formulas.join(' · ')}</p> : null}<p><ClyMathText text={item.why} /></p></div> : null}
      </article>)}
    </div>
    <p className={`mt-3 rounded-xl px-4 py-2.5 text-sm transition-shadow ${narration.flash ? 'shadow-[0_0_0_3px_var(--indigo)]' : ''}`} style={{ background: ASK_TINT }}><b>What it asks: </b><ClyMathText text={question.breakdown.ask} /></p>

    <div className="mt-6 rounded-2xl bg-paper-2 p-4">
      <h3 className="font-semibold">{checked ? 'Which part felt tricky?' : 'Did a part not make sense?'}</h3>
      <p className="mt-1 text-sm text-ink-2">{checked ? 'Pick it to hear how it is used here.' : 'Pick it and hear it explained before you solve. Nothing gives the answer away.'}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {parts.map((item, at) => <button key={item.id} type="button" aria-pressed={part === item.id} onClick={() => (part === item.id ? narration.play() : setPart(item.id))} className={`min-h-11 rounded-full border-2 px-4 text-sm font-semibold ${part === item.id ? 'border-indigo' : 'border-transparent'}`} style={{ background: TINTS[at % TINTS.length] }}>Part {String.fromCharCode(65 + at)}</button>)}
        <button type="button" onClick={() => setPart(null)} className="min-h-11 rounded-full border border-line bg-paper px-4 text-sm font-semibold text-indigo">Show the whole drawing</button>
      </div>
    </div>

    <div className="mt-5 grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <div className="rounded-2xl border border-line bg-paper p-2">
        <div style={DRAWING_VARS}><QuestionDrawingView drawing={question.drawing} active={part} showAll={!part} answered={checked} partTints={tints} activeLabel={partIndex >= 0 ? `Part ${String.fromCharCode(65 + partIndex)}` : undefined} revealed={part ? narration.revealed : undefined} /></div>
        {checked && question.working.length ? <div className="mt-2 space-y-1.5 px-2 pb-2 text-sm">{question.working.map((line, at) => <div key={at} className="rounded-lg bg-paper-2 px-3 py-2">{line.before ? <span className="mr-1"><ClyMathText text={line.before} /></span> : null}{line.tex ? <ClyMathText text={`\\(${line.tex}\\)`} /> : null}{line.text ? <ClyMathText text={line.text} /> : null}{line.after ? <span className="ml-1 text-ink-muted"><ClyMathText text={line.after} /></span> : null}</div>)}{question.finalAnswer ? <p className="px-1 pt-1 font-semibold"><ClyMathText text={question.finalAnswer} /></p> : null}</div> : null}
      </div>
      <div className="space-y-3">
        <div aria-live="polite" className="min-h-28 rounded-2xl bg-ink p-4 text-paper"><p className="text-xs font-semibold text-indigo-tint">{partIndex >= 0 ? `Part ${String.fromCharCode(65 + partIndex)}` : 'Drawing'}</p><p className="mt-1.5 text-base leading-7">{narration.caption ? <ClyMathText text={narration.caption} /> : checked ? 'Pick the part that felt tricky.' : 'Pick a part to hear it explained, or answer and press Check. Until then the drawing shows only what the question gives.'}</p></div>
        <div className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true"><i className="block h-full bg-indigo transition-[width] duration-300" style={{ width: `${beats.length ? Math.round((narration.done ? 1 : narration.at / beats.length) * 100) : 0}%` }} /></div>
        {part ? <div className="flex flex-wrap gap-2 text-sm">
          <button type="button" disabled={narration.done} onClick={() => narration.playing ? narration.pause() : narration.resume()} className="min-h-11 rounded-xl border border-indigo/30 bg-paper px-3 font-semibold text-indigo disabled:opacity-40">{narration.playing ? 'Pause' : 'Play'}</button>
          <button type="button" onClick={() => narration.play()} className="min-h-11 rounded-xl border border-indigo/30 bg-paper px-3 font-semibold text-indigo">Replay</button>
          <button type="button" aria-pressed={narration.rate !== 1} onClick={() => narration.setRate(narration.rate === 1 ? 1.25 : 1)} className="min-h-11 rounded-xl border border-indigo/30 bg-paper px-3 font-semibold text-indigo">Speed {narration.rate}×</button>
          <button type="button" aria-pressed={narration.muted} onClick={() => narration.setMuted(!narration.muted)} className="min-h-11 rounded-xl border border-indigo/30 bg-paper px-3 font-semibold text-indigo">{narration.muted ? 'Unmute' : 'Mute (captions only)'}</button>
        </div> : null}
        {beats.length ? <ol className="space-y-1 text-sm">{beats.map((beat, at) => <li key={at} className={at === narration.at && !narration.done ? 'font-semibold text-ink' : at < narration.at || narration.done ? 'text-ink-muted' : 'text-ink-2'}><ClyMathText text={beat.caption} /></li>)}</ol> : null}
        {narration.voiceMissing ? <p className="text-xs text-ink-muted">This browser did not play a voice, so the captions run on their own timing.</p> : null}
      </div>
    </div>
  </section>
}

/** Plays beats with the browser's voice, drawing each beat's pieces in as its line is said. */
function useNarration(beats: Beat[]) {
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [done, setDone] = useState(false)
  const [shown, setShown] = useState<Set<DrawingPiece>>(() => new Set())
  const [rate, setRate] = useState(1)
  const [muted, setMuted] = useState(false)
  const [flash, setFlash] = useState(false)
  const [voiceMissing, setVoiceMissing] = useState(false)
  const run = useRef(0)
  const timers = useRef<number[]>([])
  const settings = useRef({ rate, muted }); settings.current = { rate, muted }
  const hidden = useMemo(() => new Set(beats.flatMap(beat => beat.reveal)), [beats])

  const stop = useCallback(() => {
    run.current += 1
    timers.current.forEach(clearTimeout); timers.current = []
    try { window.speechSynthesis?.cancel() } catch { /* no voice */ }
    setPlaying(false)
  }, [])
  const show = (pieces: DrawingPiece[]) => { if (pieces.length) setShown(previous => { const next = new Set(previous); pieces.forEach(piece => next.add(piece)); return next }) }

  const playFrom = useCallback((start: number) => {
    stop()
    const token = run.current
    // Once the voice fails in a run, the rest of it goes on captions instead of waiting on the voice every line.
    let silent = false
    setPlaying(true); setDone(false)
    const later = (ms: number, then: () => void) => { timers.current.push(window.setTimeout(() => { if (run.current === token) then() }, ms)) }
    const step = (index: number) => {
      if (run.current !== token) return
      if (index >= beats.length) { setPlaying(false); setDone(true); return }
      const beat = beats[index]
      setAt(index)
      const seconds = sayingTime(beat.say, settings.current.rate)
      let finished = false
      const finish = () => {
        if (finished) return
        finished = true
        show(beat.reveal)
        if (beat.flash) { setFlash(true); later(1600, () => setFlash(false)) }
        later(350, () => step(index + 1))
      }
      // The time guess draws the pieces in step; a voice's word boundaries, when it reports them, move them on sooner.
      let timing = false
      const timed = () => { if (timing) return; timing = true; beat.reveal.forEach((_, k) => later((k / beat.reveal.length) * seconds * 1000, () => show(piecesAt(beat, k / beat.reveal.length)))) }
      const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
      if (settings.current.muted || !synth || silent) { timed(); later(seconds * 1000 + 300, finish); return }
      let fell = false
      const fallBack = () => { if (fell) return; fell = true; silent = true; setVoiceMissing(true); timed(); later(seconds * 1000 + 300, finish) }
      const utterance = new SpeechSynthesisUtterance(beat.say)
      const voices = synth.getVoices()
      const voice = voices.find(item => /en-IN/i.test(item.lang)) ?? voices.find(item => /^en/i.test(item.lang))
      if (voice) utterance.voice = voice
      utterance.lang = voice?.lang ?? 'en-IN'; utterance.rate = settings.current.rate
      let started = false
      utterance.onstart = () => { if (run.current === token) { started = true; timed() } }
      utterance.onboundary = event => { if (run.current === token) show(piecesAt(beat, event.charIndex / Math.max(1, beat.say.length))) }
      // A blocked voice (no click yet, say) can end at once without ever starting: that is no voice, not a finished line.
      utterance.onend = () => { if (run.current === token) { if (started) finish(); else fallBack() } }
      utterance.onerror = event => { if (run.current === token && !/interrupted|canceled/.test(event.error)) fallBack() }
      synth.speak(utterance)
      // Some browsers (and blocked voices) never start: fall back to captions on the same timing.
      later(2500, () => { if (!started && !fell) { try { synth.cancel() } catch { /* no voice */ } fallBack() } })
    }
    step(start)
  }, [beats, stop])

  // A new part (or question) starts its narration from the top with nothing of its own drawn yet.
  useEffect(() => { setShown(new Set()); setAt(0); setDone(false); if (beats.length) playFrom(0); else stop(); return stop }, [beats, playFrom, stop])

  return {
    at, playing, done, rate, muted, flash, voiceMissing,
    caption: beats.length ? beats[Math.min(at, beats.length - 1)].caption : '',
    revealed: (piece: DrawingPiece) => !hidden.has(piece) || shown.has(piece),
    play: () => { setShown(new Set()); setAt(0); if (beats.length) playFrom(0) },
    pause: stop,
    resume: () => playFrom(at),
    // A new speed or mute applies at once: the line being said starts again with it.
    setRate: (value: number) => { setRate(value); settings.current.rate = value; if (playing) playFrom(at) },
    setMuted: (value: boolean) => { setMuted(value); settings.current.muted = value; if (playing) playFrom(at) },
  }
}
