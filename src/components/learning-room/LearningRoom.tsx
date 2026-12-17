import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ExternalLink, Play } from 'lucide-react'
import { api, errorMessage, type Health, type Progress } from '@/lib/cly-api'
import { formatClock, minutesLeft, MIN_QUIZ_SEGMENT_SEC, quizStops, stopReached, type Allowance, type AnswerResult, type QuizQuestion, type RoomQuiz, type RoomVideo } from '@/lib/learning-room'
import { ClyCompanion, type ClyCompanionHandle } from '@/components/ai-companion/ClyCompanion'
import { ClyMarkdown } from '@/components/ai-companion/ClyMarkdown'
import { ClyTimeLinkContext } from '@/components/ai-companion/ClyMathText'
import { rawMath } from '@/components/ai-companion/cly-math-segments'
import { cn } from '@/lib/utils'

/**
 * The Learning Room: the learner pastes any public YouTube lecture and studies it with Cly
 * beside it. Ask Cly pauses the video and Cly answers from the two minutes before the pause;
 * the room stops for a short quiz about every nine minutes and at the end, and "Test me now"
 * asks one at any time. Doubts and quizzes count against the daily Cly minutes.
 */
const CARD = 'rounded-[20px] border border-line bg-paper p-5 shadow-sm'
const EYEBROW = 'text-[11px] font-medium uppercase tracking-[0.1em] text-ink-muted'
const PRIMARY = 'inline-flex items-center gap-1.5 rounded-full bg-indigo px-4 py-2 text-[13px] font-semibold text-paper hover:bg-indigo-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-2 disabled:opacity-40'
/** Option text written as x^16 or x^(3^15) is shown as an equation; KaTeX needs braces around more than one character. */
const optionMath = (text: string) => rawMath(text) === null ? text : text.replace(/\^\(([^()]*)\)/g, '^{$1}').replace(/\^(\d{2,})/g, '^{$1}')
const askCly = (handle: ClyCompanionHandle, quote: string) => handle.askAboutSelection({ sourceField: 'REVIEW_EXPLANATION', startOffset: 0, endOffset: Math.min(quote.length, 600), quote: quote.slice(0, 600) })
// A quiz question as the learner saw it, so Cly can explain the actual mistake.
const quizQuote = (item: QuizQuestion, result?: AnswerResult) =>
  [`Quiz: ${item.question}`, result ? `I answered ${result.response}; the right answer is ${result.answer}.` : null, ...item.options.map(option => `${option.key}. ${option.text}`)].filter(Boolean).join('\n')

// ---- The YouTube IFrame player (https://developers.google.com/youtube/iframe_api_reference).
type YouTubePlayer = { getCurrentTime(): number; getDuration(): number; seekTo(seconds: number, allowSeekAhead: boolean): void; playVideo(): void; pauseVideo(): void; destroy(): void }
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
/** The player's error codes, as the learner should read them. */
function playerErrorText(code: number) {
  if (code === 101 || code === 150 || code === 153) return 'The creator does not allow this video to play outside YouTube. Try another video.'
  if (code === 100) return 'This video is private, removed or does not exist. Only public videos can be used.'
  return 'The video could not play here. Try another video.'
}

type Opened = { video: RoomVideo; questionId: string; maxDurationSec: number; openedAt: number }
type Shared = { profileId: string; health: Health | null; companion: ClyCompanionHandle; onProgress?: (progress: Progress) => void; resumeLastDoubtOnOpen?: boolean; showTestingControls?: boolean }

export function LearningRoom({ initialVideoId, onOpenVideo, ...shared }: Shared & { initialVideoId: string | null; onOpenVideo: (videoId: string) => void }) {
  const [link, setLink] = useState('')
  const [opened, setOpened] = useState<Opened | null>(null)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A reload, or Resume from the dashboard, opens the video in the address bar once; a link
  // opened here also puts its video there, which must not open it again from the start.
  const reopened = useRef(false)
  const open = useCallback(async (url: string) => {
    reopened.current = true
    setOpening(true); setError(null)
    try {
      const result = await api<Omit<Opened, 'openedAt'>>('/learning-room/videos', { method: 'POST', body: { url } })
      // Every open starts a fresh room, even for the video already open (a new start time resets its quizzes).
      setOpened({ ...result, openedAt: Date.now() }); onOpenVideo(result.video.videoId); setLink('')
    } catch (failure) { setError(errorMessage(failure)) }
    finally { setOpening(false) }
  }, [onOpenVideo])
  useEffect(() => {
    if (initialVideoId && !reopened.current) { reopened.current = true; void open(initialVideoId) }
  }, [initialVideoId, open])
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!link.trim()) { setError('Paste a YouTube link first.'); return }
    void open(link.trim())
  }
  return <section aria-label="Learning Room">
    <form onSubmit={submit} className={cn(CARD, 'mb-5 p-4')}>
      <label htmlFor="room-link" className="text-sm font-semibold">Paste a YouTube lecture</label>
      <p className="mt-0.5 text-xs leading-5 text-ink-2">Any public video up to 15 minutes. Pause it any time to ask Cly; Cly also checks your understanding as you go.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <input id="room-link" value={link} onChange={event => { setLink(event.target.value); setError(null) }} placeholder="https://www.youtube.com/watch?v=…" inputMode="url" autoComplete="off" className="min-w-0 flex-1 rounded-xl border border-line-2 bg-paper px-3 py-2 text-sm" aria-describedby={error ? 'room-link-error' : undefined} aria-invalid={Boolean(error)} />
        <button type="submit" className={PRIMARY} disabled={opening}>{opening ? 'Opening…' : 'Open in Learning Room'}</button>
      </div>
      {error ? <p id="room-link-error" role="alert" className="mt-2 text-[13px] text-rose-ink">{error}</p> : null}
    </form>
    {opened ? <Room key={opened.openedAt} opened={opened} {...shared} /> : !opening ? <p className="rounded-xl border border-dashed border-line-2 p-6 text-center text-sm text-ink-muted">Nothing is playing yet. Paste a link above to start.</p> : null}
  </section>
}

type QuizState = { fromSec: number; toSec: number; quiz: RoomQuiz | null; error: string | null; index: number; results: Record<string, AnswerResult> }

function Room({ opened, profileId, health, companion, onProgress, resumeLastDoubtOnOpen = false, showTestingControls = false }: Shared & { opened: Opened }) {
  const { video, questionId, maxDurationSec } = opened
  const host = useRef<HTMLDivElement | null>(null)
  const player = useRef<YouTubePlayer | null>(null)
  const timeRef = useRef(video.startSec)
  const durationRef = useRef<number | null>(null)
  const [time, setTime] = useState(video.startSec)
  const [duration, setDuration] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [playerError, setPlayerError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [allowance, setAllowance] = useState<Allowance | null>(null)
  const refreshAllowance = useCallback(() => { api<Allowance>('/learning-room/allowance').then(setAllowance, () => {}) }, [])
  // Read again on return to the tab and every ten minutes, so the daily reset reaches a room left open.
  useEffect(() => {
    refreshAllowance()
    const timer = setInterval(refreshAllowance, 10 * 60_000)
    window.addEventListener('focus', refreshAllowance)
    return () => { clearInterval(timer); window.removeEventListener('focus', refreshAllowance) }
  }, [refreshAllowance])
  const left = minutesLeft(allowance)
  const outOfMinutes = left !== null && left <= 0
  const outOfMinutesRef = useRef(false)
  outOfMinutesRef.current = outOfMinutes

  // ---- Quizzes. Each covers the video since the last one (or since the learner started).
  const doneStops = useRef(new Set<number>())
  const segmentStart = useRef(video.startSec)
  const [quiz, setQuiz] = useState<QuizState | null>(null)
  const quizOpen = useRef(false)
  quizOpen.current = quiz !== null
  const startQuiz = useCallback(async (toSec: number, manual: boolean) => {
    const fromSec = segmentStart.current
    if (toSec - fromSec < MIN_QUIZ_SEGMENT_SEC) {
      if (manual) setNotice('Watch at least a minute more since your last quiz, then try again.')
      return
    }
    player.current?.pauseVideo(); setNotice(null)
    setQuiz({ fromSec, toSec, quiz: null, error: null, index: 0, results: {} })
    try {
      const result = await api<{ quiz: RoomQuiz }>(`/learning-room/videos/${video.videoId}/quizzes`, { method: 'POST', body: { fromSec: Math.floor(fromSec), toSec: Math.ceil(toSec), videoDurationSec: durationRef.current } })
      setQuiz(current => current && current.toSec === toSec ? { ...current, quiz: result.quiz } : current)
    } catch (failure) {
      setQuiz(current => current && current.toSec === toSec ? { ...current, error: errorMessage(failure) } : current)
    } finally { refreshAllowance() }
  }, [video.videoId, refreshAllowance])
  const closeQuiz = useCallback((finished: boolean, play = true) => {
    setQuiz(current => { if (current && finished) segmentStart.current = Math.max(segmentStart.current, current.toSec); return null })
    if (play && durationRef.current !== null && timeRef.current < durationRef.current - 1) player.current?.playVideo()
  }, [])

  // ---- Playback. One step to `now`: a quiz stop it reaches pauses the video.
  const tick = useRef<(now: number) => void>(() => {})
  tick.current = now => {
    const previous = timeRef.current
    timeRef.current = now; setTime(now)
    const length = durationRef.current
    if (length === null || quizOpen.current) return
    const stop = stopReached(quizStops(length), previous, now, doneStops.current)
    // With no Cly minutes left the video just keeps playing past a stop.
    if (stop !== null) { doneStops.current.add(stop); if (!outOfMinutesRef.current) void startQuiz(stop, false) }
  }
  useEffect(() => {
    if (!host.current) return
    let cancelled = false
    // Our own iframe: the site sends Referrer-Policy: no-referrer, and YouTube refuses an embed
    // with no Referer (error 153), so this one frame sends the site's origin.
    const element = document.createElement('iframe')
    const vars = new URLSearchParams({ enablejsapi: '1', origin: window.location.origin, start: String(Math.floor(video.startSec)), rel: '0', playsinline: '1', modestbranding: '1' })
    element.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.videoId)}?${vars}`
    element.referrerPolicy = 'strict-origin-when-cross-origin'
    element.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share'
    element.allowFullscreen = true
    element.title = video.title
    element.className = 'size-full border-0'
    host.current.replaceChildren(element)
    const measure = () => {
      const length = player.current?.getDuration() ?? 0
      if (!(length > 0) || durationRef.current !== null) return
      if (length > maxDurationSec + 5) { setPlayerError(`This video is ${formatClock(length)} long. The Learning Room takes videos up to ${Math.round(maxDurationSec / 60)} minutes; try a shorter one.`); player.current?.pauseVideo(); return }
      durationRef.current = length; setDuration(length)
      // Cly starts reading the video now, so a doubt or quiz later finds it ready.
      void api(`/learning-room/videos/${video.videoId}/prepare`, { method: 'POST', body: { videoDurationSec: length } }).catch(() => {})
    }
    loadYouTube().then(YT => {
      if (cancelled) return
      player.current = new YT.Player(element, {
        events: {
          onReady: measure,
          onStateChange: (event: { data: number }) => {
            setPlaying(event.data === 1)
            // Some videos only report their length once they play.
            if (event.data === 1) measure()
            if (event.data === 0 && durationRef.current !== null) tick.current(durationRef.current)
          },
          onError: (event: { data: number }) => setPlayerError(playerErrorText(event.data)),
        },
      })
    }, () => { if (!cancelled) setPlayerError('YouTube could not load. Check your connection and reload the page.') })
    return () => { cancelled = true; player.current?.destroy(); player.current = null }
  }, [video.videoId, video.startSec, video.title, maxDurationSec])
  // While playing, read the time four times a second.
  useEffect(() => {
    if (!playing || playerError) return
    const timer = setInterval(() => tick.current(player.current?.getCurrentTime() ?? timeRef.current), 250)
    return () => clearInterval(timer)
  }, [playing, playerError])
  /** The player's own time when the learner acts; the last reading can be up to a quarter-second old, or stale while paused. */
  const readNow = useCallback(() => { const now = player.current?.getCurrentTime(); if (typeof now === 'number' && Number.isFinite(now)) { timeRef.current = now; setTime(now) } return timeRef.current }, [])
  const seek = useCallback((seconds: number) => {
    const target = Math.max(0, Math.min(seconds, durationRef.current ?? seconds))
    timeRef.current = target; setTime(target)
    player.current?.seekTo(target, true); player.current?.playVideo()
    host.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [])

  // ---- Ask Cly: pause, and Cly reads the two minutes before this moment.
  const [doubtAt, setDoubtAt] = useState<number | null>(null)
  const doubtStarted = useRef<number | null>(null)
  const askAboutNow = useCallback(() => {
    player.current?.pauseVideo()
    doubtStarted.current = Date.now(); setDoubtAt(readNow())
    companion.setOpen(true)
  }, [companion, readNow])
  const resume = useCallback(() => { setDoubtAt(null); doubtStarted.current = null; player.current?.playVideo() }, [])
  // Every turn and voice start carries the position; "time stuck" for Cly's tone runs from Ask Cly, not from the start of the video.
  const turnContext = useCallback(() => ({
    videoSec: Math.floor(timeRef.current),
    videoDurationSec: durationRef.current ?? 0,
    activeSeconds: doubtStarted.current === null ? 0 : Math.min(86_400, Math.round((Date.now() - doubtStarted.current) / 1000)),
  }), [])
  // Voice pauses the video: Cly hears the video from where it stopped.
  const onVoiceActive = useCallback((active: boolean) => {
    if (!active) return
    player.current?.pauseVideo()
    if (doubtStarted.current === null) { doubtStarted.current = Date.now(); setDoubtAt(timeRef.current) }
  }, [])
  const afterReply = useCallback((progress: Progress) => { onProgress?.(progress); refreshAllowance() }, [onProgress, refreshAllowance])
  // "Ask Cly for a hint" on an unanswered quiz question goes in hint mode, so Cly does not give the answer away.
  const [ask, setAsk] = useState<{ id: number; text: string; mode: 'hint' } | null>(null)
  const askForHint = useCallback((item: QuizQuestion) => {
    companion.setOpen(true)
    setAsk({ id: Date.now(), mode: 'hint', text: `Give me a hint for this quiz question, not the answer.\n${quizQuote(item)}` })
  }, [companion])

  // The quiz opens over the paused video when the player is wide enough, otherwise just under it.
  const frame = useRef<HTMLDivElement | null>(null)
  const [wide, setWide] = useState(true)
  useEffect(() => {
    if (!frame.current) return
    const observer = new ResizeObserver(([entry]) => setWide((entry?.contentRect.width ?? 0) >= 560))
    observer.observe(frame.current)
    return () => observer.disconnect()
  }, [])

  // Cly writes this video's quizzes in the background once its length is known (the prepare call
  // above); ask every 20 s until they are ready.
  const [quizzesReady, setQuizzesReady] = useState(false)
  useEffect(() => {
    if (duration === null || quizzesReady) return
    let stopped = false
    const check = () => api<{ ready: boolean }>(`/learning-room/videos/${video.videoId}`).then(result => { if (!stopped && result.ready) setQuizzesReady(true) }, () => {})
    void check()
    const timer = setInterval(check, 20_000)
    return () => { stopped = true; clearInterval(timer) }
  }, [duration, quizzesReady, video.videoId])

  const ready = duration !== null && !playerError
  const nextStop = duration !== null ? quizStops(duration).find(stop => stop > time && !doneStops.current.has(stop)) : undefined
  const answer = async (item: QuizQuestion, choice: string) => {
    const quizId = quiz?.quiz?.id
    if (!quizId) return
    const result = await api<AnswerResult>(`/learning-room/quizzes/${quizId}/answers`, { method: 'POST', body: { questionId: item.id, choice } })
    setQuiz(current => current && current.quiz?.id === quizId ? { ...current, results: { ...current.results, [item.id]: result } } : current)
  }
  const quizCard = (overlay: boolean) => quiz ? <QuizCard overlay={overlay} state={quiz} atEnd={duration !== null && quiz.toSec >= duration - 1} onAnswer={answer} onNext={() => setQuiz(current => current ? { ...current, index: current.index + 1 } : current)} onFinish={() => closeQuiz(true)} onSkip={() => closeQuiz(false)} onWatchAgain={seconds => { closeQuiz(true, false); seek(seconds) }} onAskCly={(item, result) => result ? askCly(companion, quizQuote(item, result)) : askForHint(item)} /> : null
  return <ClyTimeLinkContext.Provider value={seek}>
    <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0"><p className={EYEBROW}>Learning Room</p><h2 className="mt-1 text-xl font-semibold tracking-tight">{video.title}</h2><p className="mt-1 text-sm text-ink-2">{video.channel}{duration !== null ? ` · ${formatClock(duration)}` : ''}</p></div>
      {left !== null ? <p role="status" className={cn('rounded-full px-3 py-1 text-xs font-semibold', outOfMinutes ? 'bg-rose/50 text-rose-ink' : 'bg-indigo-tint text-indigo')}>{outOfMinutes ? 'No Cly minutes left today' : `${left} Cly min left today`}</p> : null}
    </header>
    {/* Cly's panel sits beside the video on a wide screen (docked) and under it on a phone (inline). */}
    <div className="min-w-0 space-y-3">
        <div ref={frame} className="relative aspect-video overflow-hidden rounded-[20px] bg-ink">
          <div ref={host} className="absolute inset-0 [&>*]:size-full" />
          {quiz ? <div className={cn('absolute inset-0 bg-indigo-ink/75 backdrop-blur-[3px]', wide ? 'overflow-y-auto p-4' : 'pointer-events-none')}><p className="mb-3 inline-block rounded-full bg-paper px-3 py-1 text-xs font-semibold text-indigo">Paused for a quick quiz</p>{wide ? quizCard(true) : null}</div> : null}
          {playerError ? <div className="absolute inset-0 grid place-items-center bg-ink/90 p-6 text-center text-sm text-paper"><div><p>{playerError}</p><a className="mt-3 inline-flex items-center gap-1 font-semibold underline" href={`https://www.youtube.com/watch?v=${video.videoId}`} target="_blank" rel="noopener noreferrer">Open on YouTube<ExternalLink size={14} /></a></div></div> : null}
        </div>
        {quiz && !wide ? quizCard(false) : null}
        <div className="flex flex-wrap items-center gap-2">
          {doubtAt !== null ? <button type="button" className={PRIMARY} onClick={resume}><Play size={14} />Resume from {formatClock(doubtAt)}</button>
            : <button type="button" className={PRIMARY} disabled={!ready || outOfMinutes || Boolean(quiz)} onClick={askAboutNow}>Ask Cly about this moment</button>}
          <button type="button" className="cly-chip" disabled={!ready || outOfMinutes || Boolean(quiz)} onClick={() => void startQuiz(readNow(), true)}>Test me now</button>
          <span className="ml-auto text-xs text-ink-muted">{ready ? `${nextStop !== undefined ? `Next quiz at ${formatClock(nextStop)}` : 'No more quizzes in this video'} · ${quizzesReady ? 'quizzes ready' : 'Cly is preparing your quizzes…'}` : playerError ? '' : 'Loading the video…'}</span>
        </div>
        {duration !== null ? <div className="relative h-1.5 rounded-full bg-line-2" aria-hidden="true">
          <div className="h-full rounded-full bg-indigo/30" style={{ width: `${Math.min(100, (time / duration) * 100)}%` }} />
          {quizStops(duration).map(stop => <span key={stop} title={`Quiz at ${formatClock(stop)}`} className={cn('absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full', doneStops.current.has(stop) ? 'bg-indigo/40' : 'bg-indigo')} style={{ left: `${Math.min(99, (stop / duration) * 100)}%` }} />)}
        </div> : null}
        {doubtAt !== null ? <p className="text-xs text-ink-2">Paused at {formatClock(doubtAt)}. Cly reads the two minutes before this moment; type or speak your doubt in Cly’s panel.</p> : null}
        {outOfMinutes ? <p role="status" className="rounded-xl bg-rose/30 p-3 text-xs text-rose-ink">You have used today’s Cly minutes. The video keeps playing; Ask Cly and quizzes come back at 5:30 AM IST.</p> : null}
        {notice ? <p role="status" className="text-xs text-ink-2">{notice}</p> : null}
        <p className="text-[11px] leading-5 text-ink-muted">The video belongs to its creator and plays from YouTube. <a className="underline" href={`https://www.youtube.com/watch?v=${video.videoId}&t=${Math.floor(time)}s`} target="_blank" rel="noopener noreferrer">Watch on YouTube</a></p>
        <ClyCompanion key={`${profileId}:${questionId}`} handle={companion} questionId={questionId} questionLabel="This video" turnContext={turnContext} ask={ask} onVoiceActive={onVoiceActive} resumeLastDoubtOnOpen={resumeLastDoubtOnOpen} provider={health?.provider ?? 'mock'} voices={health?.voices} defaultVoice={health?.voiceName} defaultTeachingStyle={health?.teachingStyle} teachingStyles={health?.teachingStyles} onProgress={afterReply} showPreferences={health?.mode === 'demo' && showTestingControls} showSendButton={health?.mode === 'demo' && showTestingControls} />
    </div>
  </ClyTimeLinkContext.Provider>
}

function QuestionBody({ item, result, onAnswer }: { item: QuizQuestion; result?: AnswerResult; onAnswer: (choice: string) => Promise<void> }) {
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!choice) { setError('Choose an option first.'); return }
    setBusy(true); setError(null)
    try { await onAnswer(choice) }
    catch (failure) { setError(errorMessage(failure)) }
    finally { setBusy(false) }
  }
  return <form onSubmit={submit}>
    <ClyMarkdown content={item.question} className="text-[15px] font-medium leading-6" />
    <div role="radiogroup" aria-label="Options" className="mt-3 grid gap-2 sm:grid-cols-2">{item.options.map(option => {
      const picked = result ? result.response === option.key : choice === option.key
      const key = result && option.key === result.answer
      return <label key={option.key} className={cn('flex gap-2 rounded-xl border px-3 py-2 text-sm', result ? 'cursor-default' : 'cursor-pointer', key ? 'border-indigo bg-indigo-tint' : picked && result ? 'border-rose-ink bg-rose/40' : picked ? 'border-indigo' : 'border-line-2')}><input type="radio" name={item.id} value={option.key} checked={picked} disabled={Boolean(result)} onChange={() => { setChoice(option.key); setError(null) }} className="mt-1 accent-indigo" /><span className="font-semibold">{option.key}.</span><ClyMarkdown content={optionMath(option.text)} className="min-w-0 flex-1" /></label>
    })}</div>
    {error ? <p className="mt-2 text-[13px] text-rose-ink">{error}</p> : null}
    {result ? <div aria-live="polite" className={cn('mt-3 rounded-xl p-3 text-sm leading-6', result.correct ? 'bg-indigo-tint' : 'bg-rose/40')}><p className="font-semibold">{result.correct ? 'Right.' : `Not quite. You chose ${result.response}, which is wrong. The right answer is ${result.answer}.`}</p><p className="mt-1 font-medium">{result.correct ? 'Why it is right' : `Why ${result.answer} is right`}</p><ClyMarkdown content={result.explanation} /></div>
      : <button type="submit" className={cn(PRIMARY, 'mt-3')} disabled={busy}>{busy ? 'Checking…' : 'Check'}</button>}
  </form>
}

function QuizCard({ state, overlay, atEnd, onAnswer, onNext, onFinish, onSkip, onWatchAgain, onAskCly }: { state: QuizState; overlay: boolean; atEnd: boolean; onAnswer: (item: QuizQuestion, choice: string) => Promise<void>; onNext: () => void; onFinish: () => void; onSkip: () => void; onWatchAgain: (seconds: number) => void; onAskCly: (item: QuizQuestion, result?: AnswerResult) => void }) {
  const questions = state.quiz?.questions ?? []
  const item = questions[state.index]
  const result = item ? state.results[item.id] : undefined
  const last = state.index >= questions.length - 1
  const right = questions.filter(question => state.results[question.id]?.correct).length
  return <section role="dialog" aria-label="Quiz" className={cn(CARD, 'border-indigo/40', overlay && 'mx-auto max-w-2xl border-paper/40 bg-paper/90 p-4 shadow-2xl backdrop-blur-md sm:p-5')}>
    <p className={EYEBROW}>Quiz on {formatClock(state.fromSec)}–{formatClock(state.toSec)}{item ? ` · Question ${state.index + 1} of ${questions.length}` : ''}</p>
    {state.error ? <div className="mt-2 text-sm"><p role="alert" className="text-rose-ink">{state.error}</p><button type="button" className={cn(PRIMARY, 'mt-3')} onClick={onSkip}>{atEnd ? 'Close' : 'Continue the video'}</button></div>
      : !state.quiz ? <p role="status" className="mt-2 text-sm text-ink-2">Cly is writing questions on what you just watched…</p>
      : item ? <>
        <div className="mt-2"><QuestionBody key={item.id} item={item} result={result} onAnswer={choice => onAnswer(item, choice)} /></div>
        <div className="mt-4 flex flex-wrap gap-2">{result ? <>
          {last ? <button type="button" className={PRIMARY} onClick={onFinish}>{atEnd ? `Done · ${right} of ${questions.length} right` : <>Continue the video · {right} of {questions.length} right <Play size={13} /></>}</button> : <button type="button" className={PRIMARY} onClick={onNext}>Next question</button>}
          <button type="button" className="cly-chip" onClick={() => onWatchAgain(result.sourceStartSec)}>Watch {formatClock(result.sourceStartSec)} again</button>
          {!result.correct ? <button type="button" className="cly-chip" onClick={() => onAskCly(item, result)}>Ask Cly why</button> : null}
        </> : <><button type="button" className="cly-chip" onClick={onSkip}>Skip the quiz</button><button type="button" className="cly-chip" onClick={() => onAskCly(item)}>Ask Cly for a hint</button></>}</div>
      </> : null}
  </section>
}
