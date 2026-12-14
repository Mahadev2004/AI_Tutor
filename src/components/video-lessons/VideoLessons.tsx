import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, Bookmark, Check, ExternalLink, Play, X } from 'lucide-react'
import { api, errorMessage, type Health, type Progress } from '@/lib/cly-api'
import { chapterIndexAt, END_SLACK_SEC, formatClock, notePauses, playingStep, PLAYING_STEP_MAX_SEC, readProgress, saveProgress, type AnswerResult, type EndCheckQuestion, type LessonCheckpoint, type LessonNote, type LessonProgress, type VideoLesson, type VideoLessonSummary } from '@/lib/video-lessons'
import { ClyCompanion, type ClyCompanionHandle } from '@/components/ai-companion/ClyCompanion'
import { ClyMarkdown } from '@/components/ai-companion/ClyMarkdown'
import { ClyTimeLinkContext } from '@/components/ai-companion/ClyMathText'
import { rawMath } from '@/components/ai-companion/cly-math-segments'
import { cn } from '@/lib/utils'

/**
 * Video lessons, ported from Clymber's video-lessons feature for the test page: a creator's
 * YouTube lecture, credited and embedded, with a timeline of chapters, quick checks that pause
 * the video, Cly notes on the teacher's slips, saved moments, a five-question end check when the
 * video ends, and Cly beside it knowing where in the video the learner is.
 */
const CARD = 'rounded-[20px] border border-line bg-paper p-5 shadow-sm'
const EYEBROW = 'text-[11px] font-medium uppercase tracking-[0.1em] text-ink-muted'
const PRIMARY = 'inline-flex items-center gap-1.5 rounded-full bg-indigo px-4 py-2 text-[13px] font-semibold text-paper hover:bg-indigo-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-2 disabled:opacity-40'
/** Lesson data writes powers as x^16 or x^(3^15); shown as an equation, KaTeX needs braces around more than one character. */
export const lessonMath = (text: string) => rawMath(text) === null ? text : text.replace(/\^\(([^()]*)\)/g, '^{$1}').replace(/\^(\d{2,})/g, '^{$1}')
const watchedShare = (progress: LessonProgress, durationSec: number) => Math.min(1, progress.watchedSec / Math.max(1, durationSec))
const askCly = (handle: ClyCompanionHandle, quote: string) => handle.askAboutSelection({ sourceField: 'REVIEW_EXPLANATION', startOffset: 0, endOffset: Math.min(quote.length, 600), quote: quote.slice(0, 600) })
// A check as the learner sees it: the question, what they chose, and the options, so Cly can explain the actual mistake.
const checkQuote = (label: string, item: LessonCheckpoint | EndCheckQuestion, result?: AnswerResult) =>
  [`${label}: ${item.question}`, result ? `I answered ${result.response}; the right answer is ${result.answer}.` : null, ...(item.format === 'MCQ' ? item.options.map(option => `${option.key}. ${option.text}`) : [])].filter(Boolean).join('\n')

export function VideoLessonLibrary({ profileId, onOpen }: { profileId: string; onOpen: (lessonId: string) => void }) {
  const [lessons, setLessons] = useState<VideoLessonSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    const abort = new AbortController()
    api<{ lessons: VideoLessonSummary[] }>('/video-lessons', { signal: abort.signal }).then(result => setLessons(result.lessons), failure => { if (!abort.signal.aborted) setError(errorMessage(failure)) })
    return () => abort.abort()
  }, [])
  if (error) return <p role="alert" className="rounded-xl border border-rose bg-rose/40 p-4 text-sm text-rose-ink">{error}</p>
  if (!lessons) return <p role="status" className="py-6 text-sm text-ink-muted">Loading video lessons…</p>
  if (!lessons.length) return <p className="rounded-xl border border-line bg-paper p-4 text-sm">No video lessons are loaded on this server.</p>
  return <section aria-label="Video lessons">
    <p className="mb-4 text-sm leading-6 text-ink-2">Free lectures from YouTube creators, with a quick check after each idea, Cly’s notes on the teacher’s slips and a short check at the end. Ask Cly about any moment while you watch.</p>
    <ul className="grid gap-4 sm:grid-cols-2">{lessons.map(lesson => {
      const share = watchedShare(readProgress(profileId, lesson.id), lesson.durationSec)
      return <li key={lesson.id}><button type="button" onClick={() => onOpen(lesson.id)} className="group block w-full overflow-hidden rounded-[20px] border border-line bg-paper text-left shadow-sm transition hover:border-indigo/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo">
        <span className="relative block aspect-video bg-paper-2"><img src={`https://i.ytimg.com/vi/${lesson.youtubeId}/mqdefault.jpg`} alt="" loading="lazy" className="size-full object-cover" /><span className="absolute bottom-2 right-2 rounded-md bg-ink/80 px-1.5 py-0.5 text-[11px] font-semibold text-paper">{formatClock(lesson.durationSec)}</span>{share > 0 ? <span className="absolute inset-x-0 bottom-0 h-1 bg-ink/20"><span className="block h-full bg-indigo" style={{ width: `${share * 100}%` }} /></span> : null}</span>
        <span className="block p-4"><span className={EYEBROW}>{lesson.section} · {lesson.topic}</span><span className="mt-1 block font-semibold leading-snug group-hover:text-indigo">{lesson.title}</span><span className="mt-1 block text-xs text-ink-2">{lesson.teacher ? `${lesson.teacher} · ` : ''}{lesson.channel}</span><span className="mt-2 block text-xs text-ink-muted">{lesson.chapters} chapters · {lesson.checkpoints} quick checks · {share >= 0.9 ? 'Done' : share > 0 ? `${Math.min(99, Math.round(share * 100))}% watched` : 'Not started'}</span></span>
      </button></li>
    })}</ul>
  </section>
}

// ---- The YouTube IFrame player (https://developers.google.com/youtube/iframe_api_reference).
type YouTubePlayer = { getCurrentTime(): number; seekTo(seconds: number, allowSeekAhead: boolean): void; playVideo(): void; pauseVideo(): void; destroy(): void }
type YouTubeApi = { Player: new (element: HTMLElement, options: object) => YouTubePlayer }
declare global { interface Window { YT?: YouTubeApi; onYouTubeIframeAPIReady?: () => void } }
let youTubeApi: Promise<YouTubeApi> | null = null
function loadYouTube(): Promise<YouTubeApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  youTubeApi ??= new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(window.YT!) }
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = () => { youTubeApi = null; reject(new Error('YouTube could not load.')) }
    document.head.append(script)
  })
  return youTubeApi
}

type Response = { format: 'MCQ'; choice: string } | { format: 'TITA'; value: string }
type Props = { lessonId: string; profileId: string; health: Health | null; companion: ClyCompanionHandle; onBack: () => void; onProgress?: (progress: Progress) => void; resumeLastDoubtOnOpen?: boolean; showTestingControls?: boolean }

export function VideoLessonPage({ lessonId, profileId, health, companion, onBack, onProgress, resumeLastDoubtOnOpen = false, showTestingControls = false }: Props) {
  const [lesson, setLesson] = useState<VideoLesson | null>(null)
  const [questionId, setQuestionId] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [progress, setProgress] = useState<LessonProgress>(() => readProgress(profileId, lessonId))
  const progressRef = useRef(progress)
  const update = useCallback((change: (current: LessonProgress) => LessonProgress) => {
    progressRef.current = change(progressRef.current); setProgress(progressRef.current); saveProgress(profileId, lessonId, progressRef.current)
  }, [profileId, lessonId])
  useEffect(() => {
    const abort = new AbortController()
    api<{ lesson: VideoLesson; questionId: string }>(`/video-lessons/${encodeURIComponent(lessonId)}`, { signal: abort.signal })
      .then(result => { setLesson(result.lesson); setQuestionId(result.questionId) }, failure => { if (!abort.signal.aborted) setLoadError(errorMessage(failure)) })
    return () => abort.abort()
  }, [lessonId])

  // ---- Playback. Resume where the learner left off, unless that was the very end.
  const host = useRef<HTMLDivElement | null>(null)
  const player = useRef<YouTubePlayer | null>(null)
  const timeRef = useRef(0)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [playerError, setPlayerError] = useState<string | null>(null)
  const [endedThisVisit, setEndedThisVisit] = useState(false)
  const [openCheckId, setOpenCheckId] = useState<string | null>(null)
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set())
  const [shownNotes, setShownNotes] = useState<Set<string>>(() => new Set())
  const [openNoteId, setOpenNoteId] = useState<string | null>(null)
  const [revealed, setRevealed] = useState<Map<string, { answer: string; why: string }>>(() => new Map())
  const checkCard = useRef<HTMLDivElement | null>(null)
  const endCard = useRef<HTMLDivElement | null>(null)
  const seek = useCallback((seconds: number, play = true) => {
    const target = Math.max(0, Math.min(seconds, lesson?.source.durationSec ?? seconds))
    timeRef.current = target; setTime(target); setOpenCheckId(null)
    player.current?.seekTo(target, true)
    if (play) player.current?.playVideo()
    host.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [lesson?.source.durationSec])

  useEffect(() => {
    if (!lesson || !host.current) return
    let cancelled = false
    const start = progressRef.current.lastSec < lesson.source.durationSec - 15 ? progressRef.current.lastSec : 0
    timeRef.current = start; setTime(start)
    // Our own iframe: the site sends Referrer-Policy: no-referrer, and YouTube refuses an embed
    // with no Referer (error 153), so this one frame sends the site's origin.
    const element = document.createElement('iframe')
    const vars = new URLSearchParams({ enablejsapi: '1', origin: window.location.origin, start: String(Math.floor(start)), rel: '0', playsinline: '1', modestbranding: '1' })
    element.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(lesson.source.youtubeId)}?${vars}`
    element.referrerPolicy = 'strict-origin-when-cross-origin'
    element.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share'
    element.allowFullscreen = true
    element.title = lesson.source.title
    element.className = 'size-full border-0'
    host.current.replaceChildren(element)
    loadYouTube().then(YT => {
      if (cancelled) return
      player.current = new YT.Player(element, {
        events: {
          onStateChange: (event: { data: number }) => {
            setPlaying(event.data === 1)
            if (event.data === 2) update(current => ({ ...current, lastSec: timeRef.current }))
            if (event.data === 0) {
              tick.current(lesson.source.durationSec)
              setEndedThisVisit(true)
              update(current => ({ ...current, lastSec: 0, watchedSec: lesson.source.durationSec }))
              setTimeout(() => endCard.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 100)
            }
          },
          onError: (event: { data: number }) => setPlayerError(event.data === 101 || event.data === 150 ? 'The creator does not allow this video to play outside YouTube.' : 'The video could not play here.'),
        },
      })
    }, () => { if (!cancelled) setPlayerError('YouTube could not load. Check your connection and reload the page.') })
    return () => { cancelled = true; player.current?.destroy(); player.current = null }
  }, [lesson, update])

  // One playback step to `now`; the ended event runs it too, so a check at the very end still opens.
  const tick = useRef<(now: number) => void>(() => {})
  tick.current = now => {
    if (!lesson) return
    const previous = timeRef.current
    timeRef.current = now; setTime(now)
    // Only playing moves "watched" on; a jump ahead does not unlock the end check. Saved about once a second.
    if (now >= previous && now - previous <= PLAYING_STEP_MAX_SEC && now >= progressRef.current.watchedSec + 1) update(current => ({ ...current, watchedSec: now, lastSec: now - current.lastSec >= 5 ? now : current.lastSec }))
    const step = playingStep(lesson, previous, now, { answers: progressRef.current.answers, skipped, shownNotes })
    if (step.check) {
      player.current?.pauseVideo(); setOpenCheckId(step.check.id); setOpenNoteId(null)
      setTimeout(() => checkCard.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 50)
    } else if (step.note) {
      const note = step.note
      setShownNotes(current => new Set(current).add(note.id)); setOpenNoteId(note.id)
      if (notePauses(note)) player.current?.pauseVideo()
    }
  }
  // While playing, read the time four times a second: a quick check or a Cly note due in this step pauses or shows.
  useEffect(() => {
    if (!playing || !lesson) return
    const timer = setInterval(() => tick.current(player.current?.getCurrentTime() ?? timeRef.current), 250)
    return () => clearInterval(timer)
  }, [playing, lesson])

  // A minor slip's note closes itself after 12 seconds.
  const openNote = lesson?.clyNotes.find(note => note.id === openNoteId) ?? null
  useEffect(() => {
    if (openNote?.kind !== 'TEACHER_ERROR' || !openNote.minor) return
    const timer = setTimeout(() => setOpenNoteId(null), 12_000)
    return () => clearTimeout(timer)
  }, [openNote])

  const answer = useCallback(async (id: string, response: Response) => {
    const result = await api<Omit<AnswerResult, 'response'>>(`/video-lessons/${encodeURIComponent(lessonId)}/answers`, { method: 'POST', body: { questionId: id, ...response } })
    // The first answer is the one kept, like a CAT question.
    update(current => current.answers[id] ? current : { ...current, answers: { ...current.answers, [id]: { ...result, response: response.format === 'MCQ' ? response.choice : response.value.trim() } } })
  }, [lessonId, update])
  const reveal = useCallback(async (noteId: string) => {
    const result = await api<{ answer: string; why: string }>(`/video-lessons/${encodeURIComponent(lessonId)}/notes/${noteId}/reveal`, { method: 'POST', body: {} })
    setRevealed(current => new Map(current).set(noteId, result))
  }, [lessonId])

  // Cly hears where the video is with every turn and voice start.
  const openCheckRef = useRef<string | null>(null)
  openCheckRef.current = openCheckId && !progress.answers[openCheckId] ? openCheckId : null
  const revealedRef = useRef<string[]>([])
  revealedRef.current = [...revealed.keys()]
  const turnContext = useCallback(() => ({ videoSec: Math.floor(timeRef.current), ...(openCheckRef.current ? { openCheckId: openCheckRef.current } : {}), ...(revealedRef.current.length ? { revealedNoteIds: revealedRef.current } : {}) }), [])
  const playFrom = useCallback((seconds: number) => seek(seconds), [seek])
  // Voice pauses the video: Cly hears the lesson from where it stopped.
  const onVoiceActive = useCallback((active: boolean) => { if (active) player.current?.pauseVideo() }, [])
  const [ask, setAsk] = useState<{ id: number; text: string; extra: Record<string, unknown> } | null>(null)
  const recap = useCallback(() => {
    const current: LessonProgress = progressRef.current
    companion.setOpen(true)
    setAsk({ id: Date.now(), text: 'Recap this lesson for me.', extra: { videoSec: Math.floor(timeRef.current), recap: { watchedSec: Math.floor(current.watchedSec), moments: current.moments, answers: Object.entries(current.answers).map(([id, result]) => ({ id, response: result.response })) } } })
  }, [companion])
  // The quick check opens over the paused video when the player is wide enough, otherwise just under it.
  const frame = useRef<HTMLDivElement | null>(null)
  const [wide, setWide] = useState(true)
  useEffect(() => {
    if (!frame.current) return
    const observer = new ResizeObserver(([entry]) => setWide((entry?.contentRect.width ?? 0) >= 560))
    observer.observe(frame.current)
    return () => observer.disconnect()
  }, [lesson])

  const [moment, setMoment] = useState<{ atSec: number; note: string } | null>(null)
  function saveMoment(event: FormEvent) {
    event.preventDefault()
    if (!moment) return
    update(current => ({ ...current, moments: [...current.moments.slice(-99), { atSec: moment.atSec, note: moment.note.trim().slice(0, 300) }].sort((a, b) => a.atSec - b.atSec) }))
    setMoment(null)
  }

  if (loadError) return <><button type="button" className="cly-chip mb-4" onClick={onBack}><ArrowLeft size={15} />All video lessons</button><p role="alert" className="rounded-xl border border-rose bg-rose/40 p-4 text-sm text-rose-ink">{loadError}</p></>
  if (!lesson || !questionId) return <p role="status" className="py-6 text-sm text-ink-muted">Loading the lesson…</p>
  const chapterIndex = chapterIndexAt(lesson.chapters, time)
  const openCheck = lesson.checkpoints.find(item => item.id === openCheckId) ?? null
  const endUnlocked = lesson.endCheck.length > 0 && (endedThisVisit || progress.watchedSec >= lesson.source.durationSec - END_SLACK_SEC)
  const answeredChecks = lesson.checkpoints.filter(item => progress.answers[item.id]).length
  const checkCardFor = (item: LessonCheckpoint, overlay: boolean) => <CheckCard key={item.id} overlay={overlay} item={item} label={`Quick check ${lesson.checkpoints.indexOf(item) + 1} of ${lesson.checkpoints.length}`} result={progress.answers[item.id]} onAnswer={response => answer(item.id, response)} onSkip={() => { setSkipped(current => new Set(current).add(item.id)); setOpenCheckId(null); if (timeRef.current < lesson.source.durationSec - 1) player.current?.playVideo() }} onContinue={() => { setOpenCheckId(null); if (timeRef.current < lesson.source.durationSec - 1) player.current?.playVideo() }} onWatchAgain={() => seek(item.sourceStartSec)} onAskCly={() => askCly(companion, checkQuote('Quick check', item, progress.answers[item.id]))} />
  return <ClyTimeLinkContext.Provider value={playFrom}>
    <button type="button" className="cly-chip mb-4" onClick={onBack}><ArrowLeft size={15} />All video lessons</button>
    <header className="mb-4"><p className={EYEBROW}>{lesson.section} · {lesson.topic} · Video lesson</p><h2 className="mt-1 text-xl font-semibold tracking-tight">{lesson.title}</h2><p className="mt-1 text-sm text-ink-2">{lesson.teacher ? `${lesson.teacher} · ` : ''}{lesson.source.channel} · {Math.max(1, Math.round(lesson.source.durationSec / 60))} min · <span className="font-medium text-indigo">{Math.min(99, Math.round(watchedShare(progress, lesson.source.durationSec) * 100))}% watched · {answeredChecks} of {lesson.checkpoints.length} checks</span></p></header>
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-4">
        <div ref={frame} className="relative aspect-video overflow-hidden rounded-[20px] bg-ink">
          <div ref={host} className="absolute inset-0 [&>*]:size-full" />
          {openCheck ? <div className={cn('absolute inset-0 bg-indigo-ink/75 backdrop-blur-[3px]', wide ? 'overflow-y-auto p-4' : 'pointer-events-none')}><p className="mb-3 inline-block rounded-full bg-paper px-3 py-1 text-xs font-semibold text-indigo">Paused for a quick check</p>{wide ? <div ref={checkCard}>{checkCardFor(openCheck, true)}</div> : null}</div> : null}
          {playerError ? <div className="absolute inset-0 grid place-items-center bg-ink/90 p-6 text-center text-sm text-paper"><div><p>{playerError}</p><a className="mt-3 inline-flex items-center gap-1 font-semibold underline" href={lesson.source.url} target="_blank" rel="noopener noreferrer">Watch on YouTube<ExternalLink size={14} /></a></div></div> : null}
        </div>
        <Timeline lesson={lesson} time={time} progress={progress} shownNotes={shownNotes} onSeek={seek} onOpenCheck={id => { player.current?.pauseVideo(); setOpenCheckId(id) }} />
        {openCheck && !wide ? <div ref={checkCard}>{checkCardFor(openCheck, false)}</div> : null}
        {openNote ? <NoteCard key={openNote.id} note={openNote} revealed={revealed.get(openNote.id)} onReveal={() => reveal(openNote.id)} onClose={() => setOpenNoteId(null)} onContinue={() => { setOpenNoteId(null); player.current?.playVideo() }} onAskCly={() => askCly(companion, openNote.kind === 'UNSOLVED' ? openNote.question : `The video says "${openNote.videoSays}"; correct: ${openNote.correct}`)} /> : null}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-2">
          <button type="button" className="cly-chip" onClick={() => { player.current?.pauseVideo(); setMoment({ atSec: Math.floor(timeRef.current), note: '' }) }}><Bookmark size={14} />Save this moment</button>
          <a className="inline-flex items-center gap-1 hover:text-indigo" href={`${lesson.source.url}&t=${Math.floor(time)}s`} target="_blank" rel="noopener noreferrer">Lecture by <span className="font-semibold">{lesson.source.channel}</span> · Watch on YouTube<ExternalLink size={13} /></a>
        </div>
        {moment ? <form onSubmit={saveMoment} className={cn(CARD, 'flex flex-wrap items-end gap-2 p-4')}><label className="min-w-0 flex-1 text-xs text-ink-muted">Note for {formatClock(moment.atSec)} (optional)<input autoFocus value={moment.note} maxLength={300} onChange={event => setMoment({ ...moment, note: event.target.value })} className="mt-1 block w-full rounded-xl border border-line-2 bg-paper px-3 py-2 text-sm text-ink" /></label><button type="submit" className={PRIMARY}>Save</button><button type="button" className="cly-chip" onClick={() => setMoment(null)}>Cancel</button></form> : null}
        <p className="text-[11px] leading-5 text-ink-muted">The lecture belongs to its creator and plays from YouTube. Clymber wrote the chapters, checks and notes around it.</p>
      </div>
      <aside className="min-w-0 space-y-4">
        <ChapterCard lesson={lesson} index={chapterIndex} time={time} progress={progress} onSeek={seek} onAsk={prompt => askCly(companion, prompt)} endUnlocked={endUnlocked} />
        {endUnlocked ? <div ref={endCard}><EndCheck questions={lesson.endCheck} answers={progress.answers} onAnswer={answer} onWatchAgain={seek} onAskCly={question => askCly(companion, checkQuote('End check', question, progress.answers[question.id]))} onRecap={recap} /></div> : null}
        <MyNotes lesson={lesson} progress={progress} shownNotes={shownNotes} onSeek={seek} onOpenNote={setOpenNoteId} onRecap={recap} onDelete={index => update(current => ({ ...current, moments: current.moments.filter((_, i) => i !== index) }))} />
      </aside>
    </div>
    <ClyCompanion key={`${profileId}:${questionId}`} handle={companion} questionId={questionId} questionLabel="This lesson" turnContext={turnContext} ask={ask} onVoiceActive={onVoiceActive} resumeLastDoubtOnOpen={resumeLastDoubtOnOpen} provider={health?.provider ?? 'mock'} voices={health?.voices} defaultVoice={health?.voiceName} defaultTeachingStyle={health?.teachingStyle} teachingStyles={health?.teachingStyles} onProgress={onProgress} showPreferences={health?.mode === 'demo' && showTestingControls} showSendButton={health?.mode === 'demo' && showTestingControls} />
  </ClyTimeLinkContext.Provider>
}

function Timeline({ lesson, time, progress, shownNotes, onSeek, onOpenCheck }: { lesson: VideoLesson; time: number; progress: LessonProgress; shownNotes: ReadonlySet<string>; onSeek: (seconds: number) => void; onOpenCheck: (id: string) => void }) {
  const duration = lesson.source.durationSec
  const at = (seconds: number) => `${Math.min(100, Math.max(0, (seconds / duration) * 100))}%`
  const index = chapterIndexAt(lesson.chapters, time)
  const next = lesson.checkpoints.find(item => item.atSec > time && !progress.answers[item.id])
  return <div>
    <div className="relative h-6">
      <div className="absolute inset-x-0 top-2 flex h-2 gap-0.5">{lesson.chapters.map(chapter => <button key={chapter.id} type="button" title={`${formatClock(chapter.startSec)} ${chapter.title}`} aria-label={`Play chapter "${chapter.title}" from ${formatClock(chapter.startSec)}`} onClick={() => onSeek(chapter.startSec)} className="relative h-full overflow-hidden rounded-full bg-indigo-tint hover:brightness-95" style={{ flexGrow: Math.max(1, chapter.endSec - chapter.startSec), flexBasis: 0 }}><span className="absolute inset-y-0 left-0 bg-indigo/70" style={{ width: `${Math.min(100, Math.max(0, ((progress.watchedSec - chapter.startSec) / Math.max(1, chapter.endSec - chapter.startSec)) * 100))}%` }} /></button>)}</div>
      <span aria-hidden="true" className="pointer-events-none absolute top-0.5 h-5 w-0.5 -translate-x-1/2 rounded bg-ink" style={{ left: at(time) }} />
      {lesson.checkpoints.map((item, i) => {
        const done = progress.answers[item.id]
        return <button key={item.id} type="button" onClick={() => progress.watchedSec >= item.atSec || done ? onOpenCheck(item.id) : onSeek(item.sourceStartSec)} title={`Quick check ${i + 1} at ${formatClock(item.atSec)}`} aria-label={`Quick check ${i + 1} at ${formatClock(item.atSec)}${done ? (done.correct ? ', right' : ', missed') : ''}`} className={cn('absolute top-1 grid size-4 -translate-x-1/2 place-items-center rounded-full border-2 border-indigo', done ? 'bg-indigo text-paper' : 'bg-paper')} style={{ left: at(item.atSec) }}>{done ? <Check size={9} strokeWidth={4} /> : null}</button>
      })}
      {lesson.clyNotes.filter(note => shownNotes.has(note.id)).map(note => <button key={note.id} type="button" onClick={() => onSeek(note.atSec)} title={`Cly note at ${formatClock(note.atSec)}`} aria-label={`Cly note at ${formatClock(note.atSec)}`} className="absolute top-1.5 size-3 -translate-x-1/2 rotate-45 bg-rose-ink" style={{ left: at(note.atSec) }} />)}
    </div>
    <div className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-ink-2"><span>Chapter {index + 1} of {lesson.chapters.length} · {lesson.chapters[index]?.title}</span><span className="tabular-nums">{formatClock(time)} / {formatClock(duration)}{next ? ` · Next quick check at ${formatClock(next.atSec)}` : ''}</span></div>
  </div>
}

/** One question, a quick check or an end-check question: choose or type, Check, then right or wrong and why. */
function QuestionBody({ item, result, onAnswer }: { item: LessonCheckpoint | EndCheckQuestion; result?: AnswerResult; onAnswer: (response: Response) => Promise<void> }) {
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!choice.trim()) { setError(item.format === 'MCQ' ? 'Choose an option first.' : 'Type your answer first.'); return }
    setBusy(true); setError(null)
    try { await onAnswer(item.format === 'MCQ' ? { format: 'MCQ', choice } : { format: 'TITA', value: choice }) }
    catch (failure) { setError(errorMessage(failure)) }
    finally { setBusy(false) }
  }
  return <form onSubmit={submit}>
    <ClyMarkdown content={item.question} className="text-[15px] font-medium leading-6" />
    {item.format === 'MCQ' ? <div role="radiogroup" aria-label="Options" className="mt-3 grid gap-2 sm:grid-cols-2">{item.options.map(option => {
      const picked = result ? result.response === option.key : choice === option.key
      const key = result && option.key === result.answer
      return <label key={option.key} className={cn('flex gap-2 rounded-xl border px-3 py-2 text-sm', result ? 'cursor-default' : 'cursor-pointer', key ? 'border-indigo bg-indigo-tint' : picked && result ? 'border-rose-ink bg-rose/40' : picked ? 'border-indigo' : 'border-line-2')}><input type="radio" name={item.id} value={option.key} checked={picked} disabled={Boolean(result)} onChange={() => { setChoice(option.key); setError(null) }} className="mt-1 accent-indigo" /><span className="font-semibold">{option.key}.</span><ClyMarkdown content={lessonMath(option.text)} className="min-w-0 flex-1" /></label>
    })}</div> : <label className="mt-3 block text-xs text-ink-muted">Your answer<input inputMode="decimal" value={result ? result.response : choice} disabled={Boolean(result)} onChange={event => { setChoice(event.target.value); setError(null) }} className="mt-1 block w-40 rounded-xl border border-line-2 bg-paper px-3 py-2 text-sm text-ink" /></label>}
    {error ? <p className="mt-2 text-[13px] text-rose-ink">{error}</p> : null}
    {result ? <div aria-live="polite" className={cn('mt-3 rounded-xl p-3 text-sm leading-6', result.correct ? 'bg-indigo-tint' : 'bg-rose/40')}><p className="font-semibold">{result.correct ? 'Right.' : item.format === 'MCQ' ? `Not quite. You chose ${result.response}, which is wrong. The right answer is ${result.answer}.` : `Not quite. You typed ${result.response}; the right answer is ${result.answer}.`}</p><p className="mt-1 font-medium">{result.correct ? 'Why it is right' : `Why ${result.answer} is right`}</p><ClyMarkdown content={result.explanation} /></div>
      : <button type="submit" className={cn(PRIMARY, 'mt-3')} disabled={busy}>{busy ? 'Checking…' : 'Check'}</button>}
  </form>
}

function CheckCard({ item, label, result, overlay, onAnswer, onSkip, onContinue, onWatchAgain, onAskCly }: { item: LessonCheckpoint; label: string; overlay: boolean; result?: AnswerResult; onAnswer: (response: Response) => Promise<void>; onSkip: () => void; onContinue: () => void; onWatchAgain: () => void; onAskCly: () => void }) {
  return <section role="dialog" aria-label={label} className={cn(CARD, 'border-indigo/40', overlay && 'mx-auto max-w-2xl border-paper/40 bg-paper/90 p-4 shadow-2xl backdrop-blur-md sm:p-5')}>
    <p className={EYEBROW}>{label} · {formatClock(item.atSec)}</p>
    <div className="mt-2"><QuestionBody item={item} result={result} onAnswer={onAnswer} /></div>
    <div className="mt-4 flex flex-wrap gap-2">{result ? <><button type="button" className={PRIMARY} onClick={onContinue}>Continue the video <Play size={13} /></button><button type="button" className="cly-chip" onClick={onWatchAgain}>Watch {formatClock(item.sourceStartSec)} again</button>{!result.correct ? <button type="button" className="cly-chip" onClick={onAskCly}>Ask Cly why</button> : null}</> : <><button type="button" className="cly-chip" onClick={onSkip}>Skip for now</button><button type="button" className="cly-chip" onClick={onAskCly}>Ask Cly for a hint</button></>}</div>
  </section>
}

function NoteCard({ note, revealed, onReveal, onClose, onContinue, onAskCly }: { note: LessonNote; revealed?: { answer: string; why: string }; onReveal: () => Promise<void>; onClose: () => void; onContinue: () => void; onAskCly: () => void }) {
  const [error, setError] = useState<string | null>(null)
  return <section aria-label="Cly note" className={cn(CARD, 'border-rose-ink/40')}>
    <div className="flex items-start justify-between gap-3"><p className={EYEBROW}>Cly note · {formatClock(note.atSec)} · {note.kind === 'TEACHER_ERROR' ? (note.minor ? 'A small slip' : 'A slip in the video') : 'Left unsolved in the video'}</p><button type="button" className="cly-icon-button" onClick={onClose} aria-label="Close the note"><X size={15} /></button></div>
    {note.kind === 'TEACHER_ERROR' ? <dl className="mt-2 space-y-2 text-sm leading-6"><div><dt className="font-semibold">In the video</dt><dd><ClyMarkdown content={lessonMath(note.videoSays)} /></dd></div><div><dt className="font-semibold text-indigo">Correct</dt><dd><ClyMarkdown content={lessonMath(note.correct)} /></dd></div><div><dt className="font-semibold">Why</dt><dd><ClyMarkdown content={note.why} /></dd></div></dl>
      : <div className="mt-2 text-sm leading-6"><ClyMarkdown content={note.question} />{revealed ? <div className="mt-2 rounded-xl bg-indigo-tint p-3"><p className="font-semibold">Answer</p><ClyMarkdown content={lessonMath(revealed.answer)} /><ClyMarkdown content={revealed.why} className="mt-1" /></div> : null}{error ? <p className="mt-2 text-[13px] text-rose-ink">{error}</p> : null}</div>}
    <div className="mt-3 flex flex-wrap gap-2">{note.kind === 'TEACHER_ERROR' && !note.minor ? <button type="button" className={PRIMARY} onClick={onContinue}>Continue the video <Play size={13} /></button> : null}{note.kind === 'UNSOLVED' && !revealed ? <><button type="button" className="cly-chip" onClick={onClose}>Try it</button><button type="button" className="cly-chip" onClick={() => void onReveal().catch(failure => setError(errorMessage(failure)))}>Show answer</button></> : null}<button type="button" className="cly-chip" onClick={onAskCly}>Ask Cly</button></div>
  </section>
}

function ChapterCard({ lesson, index, time, progress, onSeek, onAsk, endUnlocked }: { lesson: VideoLesson; index: number; time: number; progress: LessonProgress; onSeek: (seconds: number) => void; onAsk: (prompt: string) => void; endUnlocked: boolean }) {
  const [all, setAll] = useState(false)
  const chapter = lesson.chapters[index]!
  return <section aria-label="Chapters" className={CARD}>
    <p className={EYEBROW}>Now playing · Chapter {index + 1} of {lesson.chapters.length} · {formatClock(chapter.startSec)}–{formatClock(chapter.endSec)}</p>
    <h3 className="mt-1 font-semibold leading-snug">{chapter.title}</h3>
    <p className="mt-2 text-sm leading-6 text-ink-2">{chapter.summary}</p>
    {chapter.concepts.length ? <p className="mt-2 text-xs leading-5 text-ink-muted">Key ideas: {chapter.concepts.join(' · ')}</p> : null}
    {chapter.suggestedPrompts.length ? <div className="mt-3 flex flex-wrap gap-1.5">{chapter.suggestedPrompts.slice(0, 3).map(prompt => <button key={prompt} type="button" className="cly-chip text-[12px]" onClick={() => onAsk(prompt)}>{prompt}</button>)}</div> : null}
    <button type="button" className="mt-3 text-xs font-semibold text-indigo underline" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Hide chapters' : `See all ${lesson.chapters.length} chapters`}</button>
    {all ? <ol className="mt-2 space-y-1">{lesson.chapters.map((item, i) => <li key={item.id}><button type="button" onClick={() => onSeek(item.startSec)} className={cn('flex w-full gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-paper-2', i === index && 'bg-indigo-tint')}><span className="w-4 shrink-0 text-indigo">{progress.watchedSec >= item.endSec - 1 ? <Check size={14} /> : i === index && time > 0 ? '▸' : ''}</span><span className="w-11 shrink-0 tabular-nums text-ink-muted">{formatClock(item.startSec)}</span><span className="min-w-0 flex-1">{item.title}<span className="block text-[11px] text-ink-muted">{lesson.checkpoints.filter(check => check.chapterId === item.id).length} quick checks</span></span></button></li>)}</ol> : null}
    {lesson.endCheck.length && !endUnlocked ? <p className="mt-3 border-t border-line pt-3 text-xs text-ink-muted">End-of-lesson check · {lesson.endCheck.length} questions · unlocks when the video ends</p> : null}
  </section>
}

const DIFFICULTY = { EASY: 'Easy', MEDIUM: 'Medium', HARD: 'Hard' } as const
function EndCheck({ questions, answers, onAnswer, onWatchAgain, onAskCly, onRecap }: { questions: EndCheckQuestion[]; answers: Record<string, AnswerResult>; onAnswer: (id: string, response: Response) => Promise<void>; onWatchAgain: (seconds: number) => void; onAskCly: (question: EndCheckQuestion) => void; onRecap: () => void }) {
  const first = questions.findIndex(item => !answers[item.id])
  const [index, setIndex] = useState<number | 'score'>(first >= 0 ? first : 'score')
  const answered = questions.filter(item => answers[item.id])
  const correct = answered.filter(item => answers[item.id]!.correct).length
  // Next (or Skip) goes to the next question still to answer, coming round to the start; the score when none is left.
  const nextFrom = (from: number): number | 'score' => { for (let step = 1; step < questions.length; step++) { const i = (from + step) % questions.length; if (!answers[questions[i]!.id]) return i } return 'score' }
  const item = index === 'score' ? null : questions[index]!
  return <section aria-label="End-of-lesson check" className={cn(CARD, 'border-indigo/40')}>
    <p className={EYEBROW}>End-of-lesson check · {answered.length} of {questions.length} answered</p>
    <div className="mt-2 flex flex-wrap gap-1.5">{questions.map((question, i) => { const result = answers[question.id]; return <button key={question.id} type="button" onClick={() => setIndex(i)} aria-label={`Question ${i + 1}${result ? (result.correct ? ', right' : ', wrong') : ''}`} aria-current={index === i} className={cn('grid size-7 place-items-center rounded-full border text-xs font-semibold', index === i ? 'border-indigo ring-2 ring-indigo/30' : 'border-line-2', result ? (result.correct ? 'bg-indigo text-paper' : 'bg-rose text-rose-ink') : 'bg-paper')}>{i + 1}</button> })}<button type="button" onClick={() => setIndex('score')} className={cn('cly-chip ml-auto py-1 text-[12px]', index === 'score' && 'ring-2 ring-indigo/30')}>Score</button></div>
    {item && index !== 'score' ? <div className="mt-3" key={item.id}>
      <span className="rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-semibold text-ink-2">{DIFFICULTY[item.difficulty]}</span>
      <div className="mt-2"><QuestionBody item={item} result={answers[item.id]} onAnswer={response => onAnswer(item.id, response)} /></div>
      <div className="mt-3 flex flex-wrap gap-2">{answers[item.id] ? <><button type="button" className={PRIMARY} onClick={() => setIndex(nextFrom(index))}>Next</button><button type="button" className="cly-chip" onClick={() => onWatchAgain(item.sourceStartSec)}>Watch {formatClock(item.sourceStartSec)} again</button>{!answers[item.id]!.correct ? <button type="button" className="cly-chip" onClick={() => onAskCly(item)}>Ask Cly why</button> : null}</> : <button type="button" className="cly-chip" onClick={() => setIndex(nextFrom(index))}>Skip for now</button>}</div>
    </div> : <div className="mt-3 text-sm leading-6"><p className="text-lg font-semibold">{correct} of {questions.length} right</p>{answered.length < questions.length ? <p className="text-ink-2">{questions.length - answered.length} still to answer.</p> : null}{questions.filter(question => answers[question.id] && !answers[question.id]!.correct).map(question => <div key={question.id} className="mt-2 rounded-xl bg-rose/30 p-3"><ClyMarkdown content={question.question} className="font-medium" /><p className="mt-1 text-xs text-ink-2">You answered {answers[question.id]!.response}; the answer is {answers[question.id]!.answer}.</p><button type="button" className="mt-1 text-xs font-semibold text-indigo underline" onClick={() => onWatchAgain(question.sourceStartSec)}>Watch {formatClock(question.sourceStartSec)} again</button></div>)}<button type="button" className={cn(PRIMARY, 'mt-3')} onClick={onRecap}>Get my recap from Cly</button></div>}
  </section>
}

function MyNotes({ lesson, progress, shownNotes, onSeek, onOpenNote, onDelete, onRecap }: { lesson: VideoLesson; progress: LessonProgress; shownNotes: ReadonlySet<string>; onSeek: (seconds: number) => void; onOpenNote: (noteId: string) => void; onDelete: (index: number) => void; onRecap: () => void }) {
  const entries = useMemo(() => [
    ...progress.moments.map((item, index) => ({ at: item.atSec, key: `m${index}`, label: item.note || 'Saved moment', detail: null as string | null, index, noteId: null as string | null })),
    ...lesson.checkpoints.filter(item => progress.answers[item.id]).map(item => ({ at: item.atSec, key: item.id, label: `${progress.answers[item.id]!.correct ? '✓' : '✗'} ${item.question}`, detail: progress.answers[item.id]!.explanation as string | null, index: -1, noteId: null })),
    ...lesson.clyNotes.filter(note => shownNotes.has(note.id)).map(note => ({ at: note.atSec, key: note.id, label: note.kind === 'TEACHER_ERROR' ? `Cly: correct is ${note.correct}` : `Cly: ${note.question}`, detail: null, index: -1, noteId: note.id })),
  ].sort((a, b) => a.at - b.at), [lesson, progress, shownNotes])
  return <section aria-label="My notes" className={CARD}>
    <p className={EYEBROW}>My notes</p>
    {entries.length ? <ul className="mt-2 space-y-1.5">{entries.map(entry => <li key={entry.key} className="flex gap-2 text-[13px] leading-5"><button type="button" onClick={() => entry.noteId ? onOpenNote(entry.noteId) : onSeek(entry.at)} aria-label={entry.noteId ? `Open Cly's note at ${formatClock(entry.at)}` : `Play from ${formatClock(entry.at)}`} className="h-fit shrink-0 rounded-full bg-indigo-tint px-2 py-0.5 text-[11px] font-semibold tabular-nums text-indigo">{formatClock(entry.at)}</button><div className="min-w-0 flex-1"><ClyMarkdown content={entry.label} />{entry.detail ? <details className="text-xs text-ink-2"><summary className="cursor-pointer text-ink-muted">Explanation</summary><ClyMarkdown content={entry.detail} /></details> : null}</div>{entry.index >= 0 ? <button type="button" className="cly-icon-button size-6" onClick={() => onDelete(entry.index)} aria-label="Delete this saved moment"><X size={13} /></button> : null}</li>)}</ul>
      : <p className="mt-2 text-[13px] leading-5 text-ink-2">Saved moments, answered checks and Cly’s notes appear here.</p>}
    <button type="button" className="cly-chip mt-3" onClick={onRecap}>Recap with Cly</button>
  </section>
}
