import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ChevronLeft, ChevronRight, LogOut } from 'lucide-react'
import { api, ClyApiError, errorMessage, type DashboardResumeTarget, type Health, type Progress, type Question, type Session, type TestBank, type PaperSection } from '@/lib/cly-api'
import { ClyCompanion, useClyCompanion } from '@/components/ai-companion/ClyCompanion'
import { ClyMarkdown } from '@/components/ai-companion/ClyMarkdown'
import { CLY_HIGHLIGHT_EVENT, type ClyHighlight } from '@/components/ai-companion/ClyVisual'
import { CLY_PANEL_SIZE, ClyPanelProvider, useClyPanel } from '@/components/ai-companion/cly-panel'
import { LearningRoom } from '@/components/learning-room/LearningRoom'
// QA Revision's drawings, KaTeX and sample data load only when that page opens.
const QaBreakPage = lazy(() => import('@/components/qa-break/QaBreakPage'))

type View = 'dashboard' | 'practice' | 'room' | 'qa'
const ROOM_BANK = 'learning-room'

/** A test host around the production Cly component, not a replacement website UI. */
function TestHost() {
  const [view, setView] = useState<View>(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('view') === 'dashboard' || params.get('view') === 'practice' || params.get('view') === 'qa') return params.get('view') as View
    // ?view=lessons was the Video lessons page, now the Learning Room.
    if (params.get('view') === 'room' || params.get('view') === 'lessons') return 'room'
    return params.get('preview') === 'site' || params.get('controls') === 'test' || params.has('bank') || params.has('section') ? 'practice' : 'dashboard'
  })
  const [showTestingControls, setShowTestingControls] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    return params.get('controls') === 'test' && params.get('preview') !== 'site'
  })
  const [health, setHealth] = useState<Health | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [questions, setQuestions] = useState<Question[]>([])
  const [banks, setBanks] = useState<TestBank[]>([])
  const [bankId, setBankId] = useState(() => new URLSearchParams(window.location.search).get('bank') || 'tutor15')
  const [section, setSection] = useState<PaperSection | 'ALL'>(() => {
    const value = new URLSearchParams(window.location.search).get('section')
    return value === 'QA' || value === 'VARC' || value === 'DILR' ? value : 'ALL'
  })
  const [questionId, setQuestionId] = useState('')
  const [videoId, setVideoId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('video'))
  const [resumeQuestionId, setResumeQuestionId] = useState<string | null>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [reviewName, setReviewName] = useState('')
  const [highlight, setHighlight] = useState<ClyHighlight | null>(null)
  const revision = useRef(0)
  const resumeRevision = useRef(0)
  const pendingOpen = useRef<'dashboard' | { questionId: string } | { videoId: string } | null>(null)
  const panel = useClyPanel()
  const companion = useClyCompanion()
  const init = useCallback(async () => {
    const token = ++revision.current
    setBusy(true); setError(null)
    try {
      const [ready, identity] = await Promise.all([api<Health>('/health'), api<Session>('/session')])
      if (revision.current !== token) return
      setHealth(ready); setSession(identity)
      // The Learning Room is switched off on this site: a saved ?view=room opens the dashboard.
      if (ready.learningRoom === false) setView(current => current === 'room' ? 'dashboard' : current)
      if (identity.authenticated) {
        const [curriculum, result] = await Promise.all([api<{ questions: Question[]; banks?: TestBank[] }>('/questions'), api<{ progress: Progress }>('/progress')])
        if (revision.current !== token) return
        setQuestions(curriculum.questions); setBanks(curriculum.banks ?? []); setProgress(result.progress)
        if (curriculum.banks?.length) setBankId(current => curriculum.banks!.some(bank => bank.id === current) ? current : curriculum.banks![0]!.id)
      } else { setQuestions([]); setBanks([]); setQuestionId(''); setProgress(null) }
    } catch (error) { if (revision.current === token) setError(errorMessage(error)) }
    finally { if (revision.current === token) setBusy(false) }
  }, [])
  useEffect(() => { void init(); return () => { ++revision.current } }, [init])
  async function login(profileId: 'learner-a' | 'learner-b') {
    ++revision.current; ++resumeRevision.current; pendingOpen.current = null; companion.setOpen(false)
    setResumeQuestionId(null)
    setBusy(true); setError(null)
    // Unmount the current companion first; its audio and pending requests stop.
    setSession(null); setQuestions([]); setProgress(null)
    try { await api('/demo/login', { method: 'POST', body: { profileId } }); await init() }
    catch (error) { setError(errorMessage(error)); setBusy(false) }
  }
  async function reviewLogin(event: FormEvent) {
    event.preventDefault()
    const displayName = reviewName.trim()
    if (!displayName) { setError('Enter your name to start a review session.'); return }
    ++revision.current; ++resumeRevision.current; pendingOpen.current = null; companion.setOpen(false)
    setResumeQuestionId(null)
    setBusy(true); setError(null)
    setSession(null); setQuestions([]); setProgress(null)
    try { await api('/review/login', { method: 'POST', body: { displayName } }); await init() }
    catch (error) { setError(errorMessage(error)); setBusy(false) }
  }
  async function logout() {
    ++revision.current; ++resumeRevision.current; pendingOpen.current = null; companion.setOpen(false)
    setResumeQuestionId(null)
    setSession(null); setQuestions([]); setProgress(null); setBusy(true)
    try { await api('/logout', { method: 'POST' }); await init() }
    catch (error) { setError(errorMessage(error)); setBusy(false) }
  }
  const bankQuestions = useMemo(() => questions.filter(question => question.bankId !== ROOM_BANK && (!banks.length || question.bankId === bankId)), [questions, banks.length, bankId])
  const visibleQuestions = useMemo(() => bankQuestions.filter(question => !banks.length || section === 'ALL' || question.section === section), [bankQuestions, banks.length, section])
  useEffect(() => {
    setQuestionId(current => visibleQuestions.some(question => question.id === current) ? current : visibleQuestions[0]?.id ?? '')
  }, [visibleQuestions])
  const selected = visibleQuestions.find(question => question.id === questionId)
  const selectedBank = banks.find(bank => bank.id === bankId)
  const companionQuestionId = view === 'practice' ? selected?.id : view === 'room' && videoId ? `lr-${videoId}` : null
  useEffect(() => { companion.setOpen(false); companion.setSelection(null) }, [companionQuestionId, session?.profile?.id, view, companion.setOpen, companion.setSelection])
  useEffect(() => { setResumeQuestionId(current => current === companionQuestionId ? current : null) }, [companionQuestionId])
  // Resume and Back are explicit learner actions. Ordinary page/profile changes
  // retain the closed launcher and never start the microphone.
  useEffect(() => {
    const target = pendingOpen.current
    if (!session?.authenticated || !target) return
    if (target === 'dashboard' ? view !== 'dashboard' : 'videoId' in target ? view !== 'room' || videoId !== target.videoId : view !== 'practice' || selected?.id !== target.questionId) return
    pendingOpen.current = null; companion.setOpen(true)
  }, [view, selected?.id, videoId, session?.authenticated, companion.setOpen])
  const index = visibleQuestions.findIndex(question => question.id === questionId)
  const bankQuestionIds = new Set(bankQuestions.map(question => question.id))
  const bankUnderstood = progress?.items.filter(item => bankQuestionIds.has(item.questionId) && item.status === 'understood').length ?? 0
  function chooseView(next: View, open = false) {
    ++resumeRevision.current
    setResumeQuestionId(null)
    pendingOpen.current = open && next === 'dashboard' ? 'dashboard' : null
    companion.setOpen(false); companion.setSelection(null); setView(next); setVideoId(null)
    const url = new URL(window.location.href); url.searchParams.set('view', next); url.searchParams.delete('video'); url.searchParams.delete('lesson')
    window.history.replaceState(null, '', url)
  }
  // The Learning Room opened a video: keep it in the address bar so a reload reopens it.
  const openVideo = useCallback((next: string) => {
    setVideoId(next)
    const url = new URL(window.location.href); url.searchParams.set('view', 'room'); url.searchParams.set('video', next); url.searchParams.delete('lesson')
    window.history.replaceState(null, '', url)
  }, [])
  async function resumeLastDoubt(target: DashboardResumeTarget, signal: AbortSignal) {
    if (target.kind !== 'demo' || session?.mode !== 'demo') throw new ClyApiError('Open this question from your signed-in Clymber website to continue.')
    const token = revision.current
    const navigation = resumeRevision.current
    const current = await api<{ questions: Question[]; banks?: TestBank[] }>('/questions', { signal })
    if (revision.current !== token || resumeRevision.current !== navigation || signal.aborted) return
    const question = current.questions.find(item => item.id === target.questionId)
    if (!question) throw new ClyApiError('This question is not available in your current session. Choose a question from Practice.')
    if (question.bankId === ROOM_BANK) {
      // A Learning Room doubt: reopen that video with Cly on its last conversation.
      const video = question.id.replace(/^lr-/, '')
      setView('room'); setVideoId(video); setResumeQuestionId(question.id)
      pendingOpen.current = { videoId: video }
      companion.setSelection(null)
      const url = new URL(window.location.href); url.searchParams.set('view', 'room'); url.searchParams.set('video', video)
      window.history.replaceState(null, '', url)
      return
    }
    setQuestions(current.questions); if (current.banks) setBanks(current.banks)
    const nextBank = question.bankId ?? bankId
    setBankId(nextBank); setSection('ALL'); setQuestionId(question.id); setView('practice')
    setResumeQuestionId(question.id)
    pendingOpen.current = { questionId: question.id }
    companion.setSelection(null)
    const url = new URL(window.location.href); url.searchParams.set('view', 'practice'); url.searchParams.set('bank', nextBank); url.searchParams.delete('section')
    window.history.replaceState(null, '', url)
  }
  function chooseBank(next: string) {
    setBankId(next); setSection('ALL')
    const url = new URL(window.location.href); url.searchParams.set('bank', next); url.searchParams.delete('section')
    window.history.replaceState(null, '', url)
  }
  function chooseSection(next: PaperSection | 'ALL') {
    setSection(next)
    const url = new URL(window.location.href)
    if (next === 'ALL') url.searchParams.delete('section'); else url.searchParams.set('section', next)
    window.history.replaceState(null, '', url)
  }
  function chooseTestingControls(enabled: boolean) {
    setShowTestingControls(enabled)
    const url = new URL(window.location.href)
    if (enabled) { url.searchParams.set('controls', 'test'); url.searchParams.delete('preview') }
    else url.searchParams.delete('controls')
    window.history.replaceState(null, '', url)
  }
  const status = progress?.items.find(item => item.questionId === questionId)?.status
  // Cly's highlight visuals mark the same words in the question shown on this page.
  useEffect(() => {
    const show = (event: Event) => setHighlight((event as CustomEvent<ClyHighlight>).detail ?? null)
    window.addEventListener(CLY_HIGHLIGHT_EVENT, show)
    return () => window.removeEventListener(CLY_HIGHLIGHT_EVENT, show)
  }, [])
  useEffect(() => { setHighlight(null) }, [selected?.id])
  useEffect(() => { if (highlight) document.querySelector('mark[data-cly-mark]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [highlight])
  const markFor = (target: ClyHighlight['target'], option?: string) => highlight && highlight.target === target && (target !== 'option' || highlight.option === option) ? highlight.quote : undefined
  return <main className={`min-h-screen bg-paper-2 px-4 py-6 text-ink sm:px-8 sm:py-8 ${session?.authenticated && (view === 'dashboard' || (view === 'practice' && selected) || (view === 'room' && videoId)) && !companion.open ? 'max-lg:pr-[116px]' : ''}`} style={panel.isOpen ? { marginRight: CLY_PANEL_SIZE } : undefined}>
    <div className={`mx-auto ${view === 'room' || view === 'qa' ? 'max-w-6xl' : 'max-w-4xl'}`}>
      <header className="mb-7"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-indigo">Clymber · Cly</p><h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Try your tutor.</h1><p className="mt-2 max-w-xl text-sm leading-6 text-ink-2">A test page for the same Cly panel you’ll use on your home page and beside a question.</p></header>
      {health ? <section className="mb-5 rounded-2xl border border-line bg-paper px-4 py-3" aria-label="Test environment"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{health.provider === 'mock' ? 'Mock demo · no Gemini calls' : 'Gemini mode · live API calls'}</p><span className="text-xs text-ink-muted">{health.reviewMode ? 'Shared review site' : health.mode === 'demo' ? 'Local test profiles' : 'Website session'}</span></div><p className="mt-1 text-xs leading-5 text-ink-2">{health.provider === 'mock' ? 'Text replies are fixed examples for testing the interface and saved progress. Voice is unavailable in this mode.' : health.keyConfigured ? 'Text and microphone audio are sent to Gemini. A successful voice connection still depends on your key’s model access.' : 'No Gemini key is configured. Add GEMINI_API_KEY to the server’s .env file and restart; text and voice require it.'}</p></section> : null}
      {health?.mode === 'demo' && !health.reviewMode ? <div className="mb-5 flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-line-2 px-4 py-3"><span className="mr-1 text-xs text-ink-muted">Demo profile:</span>{(['learner-a', 'learner-b'] as const).map((id, i) => <button key={id} type="button" className="cly-chip" disabled={busy || session?.profile?.id === id} aria-pressed={session?.profile?.id === id} onClick={() => void login(id)}>{i === 0 ? 'Aditi' : 'Rohan'}</button>)}<span className="min-w-0 text-xs text-ink-muted">Separate test progress. These are not site accounts.</span></div> : null}
      {session?.authenticated ? <nav aria-label="Test view" className="mb-5 flex flex-wrap gap-2"><button type="button" className="cly-chip" aria-pressed={view === 'dashboard'} disabled={busy} onClick={() => chooseView('dashboard')}>Dashboard</button><button type="button" className="cly-chip" aria-pressed={view === 'practice'} disabled={busy} onClick={() => chooseView('practice')}>Practice</button><button type="button" className="cly-chip" aria-pressed={view === 'qa'} disabled={busy} onClick={() => chooseView('qa')}>QA Revision</button>{health?.learningRoom !== false ? <button type="button" className="cly-chip" aria-pressed={view === 'room'} disabled={busy} onClick={() => chooseView('room')}>Learning Room</button> : null}</nav> : null}
      {session?.authenticated && view === 'practice' && banks.length ? <section aria-label="Test paper" className="mb-5 rounded-2xl border border-line bg-paper p-4">
        <div className="flex flex-wrap gap-3">
          <label className="min-w-0 flex-[2] text-xs text-ink-muted">Test paper<select aria-label="Test paper" className="mt-1 block w-full rounded-xl border border-line-2 bg-paper px-3 py-2 text-sm text-ink" value={bankId} onChange={event => chooseBank(event.target.value)}>{banks.map(bank => <option key={bank.id} value={bank.id}>{bank.title} ({bank.questionCount})</option>)}</select></label>
          <label className="min-w-[110px] flex-1 text-xs text-ink-muted">Section<select aria-label="Paper section" className="mt-1 block w-full rounded-xl border border-line-2 bg-paper px-3 py-2 text-sm text-ink" value={section} onChange={event => chooseSection(event.target.value as PaperSection | 'ALL')}><option value="ALL">All sections</option>{selectedBank?.sections.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
        </div>
        <p className="mt-3 text-xs leading-5 text-ink-2">{selectedBank?.description} Your original conversations remain saved.</p>
        {selectedBank?.sourceDocumentId ? <p className="mt-2 text-xs leading-5 text-ink-muted">Paper loaded as question and teaching reference material. {selectedBank.reviewNeeded > 0 ? `${selectedBank.reviewNeeded} questions have source or answer-key issues flagged for review. ` : ''}<a className="font-medium text-indigo underline" href={`/api/cly/papers/${selectedBank.sourceDocumentId}/source`} target="_blank" rel="noreferrer">Open uploaded PDF</a></p> : null}
      </section> : null}
      {session?.authenticated && health?.mode === 'demo' ? <label className="mb-5 flex items-start gap-2 text-xs leading-5 text-ink-2"><input type="checkbox" checked={showTestingControls} onChange={event => chooseTestingControls(event.target.checked)} className="mt-1 size-4 shrink-0 accent-indigo" /><span><span className="font-medium text-ink">Show testing controls</span><br />Add progress, teaching style, language and voice choices inside Cly for this local test.</span></label> : null}
      {error ? <div role="alert" className="mb-5 rounded-xl border border-rose bg-rose/40 p-4"><p className="text-sm text-rose-ink">{error}</p><button type="button" className="cly-chip mt-2" disabled={busy} onClick={() => void init()}>Retry connection</button></div> : null}
      {busy ? <p role="status" className="py-6 text-sm text-ink-muted">Loading your test session…</p> : null}
      {!busy && !session?.authenticated && health?.reviewMode ? <form onSubmit={event => void reviewLogin(event)} className="rounded-2xl border border-line bg-paper p-6"><h2 className="font-semibold">Start your review session.</h2><p className="mt-2 text-sm leading-6 text-ink-2">Your chats and progress stay in this browser’s own session. They are not a Clymber account.</p><div className="mt-4 flex flex-wrap gap-2"><label className="min-w-0 flex-1 text-xs text-ink-muted">Your name<input value={reviewName} onChange={event => setReviewName(event.target.value)} maxLength={80} autoComplete="name" className="mt-1 block w-full rounded-xl border border-line-2 bg-paper px-3 py-2 text-sm text-ink" /></label><button type="submit" className="cly-chip self-end" disabled={busy || !reviewName.trim()}>Start</button></div></form> : null}
      {!busy && !session?.authenticated && !health?.reviewMode ? <section className="rounded-2xl border border-line bg-paper p-6"><h2 className="font-semibold">{health?.mode === 'site' ? 'Open Cly from your signed-in website.' : 'Choose a demo profile to start.'}</h2><p className="mt-2 text-sm leading-6 text-ink-2">{health?.mode === 'site' ? 'The host website must create a verified session before Cly can access the current question and your progress.' : 'Ask a question, mark your understanding, and switch profiles to check that progress stays separate.'}</p></section> : null}
      {session?.authenticated && view === 'dashboard' ? <>
        <div className="mb-3 flex items-center justify-between gap-3"><p className="text-sm text-ink-2">{session.profile?.displayName}</p><button type="button" className="cly-icon-button" onClick={() => void logout()} aria-label="Sign out of test profile" title="Sign out"><LogOut size={16} /></button></div>
        <section aria-label="Home preview" className="rounded-[20px] border border-line bg-paper p-5 shadow-sm sm:p-7"><p className="text-[11px] font-medium uppercase tracking-[0.1em] text-ink-muted">Home preview</p><h2 className="mt-2 text-xl font-semibold">Cly is ready when you are.</h2><p className="mt-3 text-sm leading-6 text-ink-2">Click the purple “Need help?” orb to see your saved progress and last doubt. You choose whether to continue a question, ask for a summary, or start a new conversation.</p><button type="button" className="cly-chip mt-5" disabled={busy} onClick={() => chooseView('practice')}>Open practice</button></section>
        <ClyCompanion key={`${session.profile?.id}:dashboard`} mode="dashboard" handle={companion} questionId={null} questionLabel="Your progress" provider={health?.provider ?? 'mock'} voices={health?.voices} defaultVoice={health?.voiceName} defaultTeachingStyle={health?.teachingStyle} teachingStyles={health?.teachingStyles} onProgress={setProgress} onResumeLastDoubt={session.mode === 'demo' ? resumeLastDoubt : undefined} showPreferences={health?.mode === 'demo' && showTestingControls} showSendButton={health?.mode === 'demo' && showTestingControls} />
      </> : null}
      {session?.authenticated && view === 'practice' && selected ? <>
        <div className="mb-3 flex items-center justify-between gap-3"><p className="text-sm text-ink-2">{session.profile?.displayName} <span className="text-ink-muted">· {bankUnderstood} / {bankQuestions.length} marked understood in this set</span></p><button type="button" className="cly-icon-button" onClick={() => void logout()} aria-label="Sign out of test profile" title="Sign out"><LogOut size={16} /></button></div>
        <section className="rounded-[20px] border border-line bg-paper p-5 shadow-sm sm:p-7" aria-label="Current question">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><label className="min-w-0 flex-1 text-xs text-ink-muted">Current question<select aria-label="Current question" value={questionId} onChange={event => setQuestionId(event.target.value)} className="mt-1 block w-full rounded-xl border border-line-2 bg-paper px-3 py-2 text-sm text-ink">{visibleQuestions.map((question, i) => <option key={question.id} value={question.id}>{question.displayNumber ?? i + 1}. {question.topic}{question.referenceStatus === 'needs_review' ? ' · source review' : ''}</option>)}</select></label><span className="rounded-full bg-indigo-tint px-3 py-1.5 text-xs font-medium text-indigo">{status === 'understood' ? 'Marked understood' : status === 'needs_review' ? 'Needs review' : status === 'in_progress' ? 'In progress' : 'Not discussed yet'}</span></div>
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-ink-muted">Question {selected.displayNumber ?? index + 1}{selected.section ? ` · ${selected.section}` : ''}{selected.slot ? ` · Slot ${selected.slot}` : ''}{selected.questionType ? ` · ${selected.questionType}` : ''}</p><h2 className="mb-4 mt-2 text-xl font-semibold">{selected.topic}</h2>
          {selected.referenceStatus === 'needs_review' ? <p role="note" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900">This question or its supplied key has an ambiguity. Cly will explain the issue and supported interpretations instead of presenting a single verified answer.</p> : null}
          {selected.context ? <details key={`${selected.bankId}:${selected.contextTitle ?? selected.id}`} open className="mb-5 rounded-xl border border-line bg-paper-2 p-4"><summary className="cursor-pointer text-sm font-semibold">{selected.contextTitle || 'Passage / shared data'}</summary><ClyMarkdown content={selected.context} className="mt-4 leading-7" mark={markFor('passage')} /></details> : null}
          <ClyMarkdown content={selected.stem} className="text-base leading-7" mark={markFor('question')} />
          {selected.options?.length ? <ol aria-label="Answer choices" className="mt-5 space-y-3">{selected.options.map(option => <li key={option.label} className="flex gap-3 rounded-xl border border-line px-3 py-2"><span className="shrink-0 text-sm font-semibold">{option.label}.</span><ClyMarkdown content={option.text} className="min-w-0 flex-1" mark={markFor('option', option.label)} /></li>)}</ol> : null}
          {selected.sourceDocumentId && selected.sourcePages?.length ? <a className="mt-4 inline-block text-xs font-medium text-indigo underline" href={`/api/cly/papers/${selected.sourceDocumentId}/source#page=${selected.sourcePages[0]}`} target="_blank" rel="noreferrer">Source: uploaded PDF, {selected.sourcePages.length === 1 ? 'page' : 'pages'} {selected.sourcePages.join(', ')}</a> : null}
          <div className="mt-7 flex justify-between border-t border-line pt-4"><button type="button" className="cly-chip" disabled={index === 0} onClick={() => setQuestionId(visibleQuestions[index - 1]!.id)}><ChevronLeft size={15} />Previous</button><button type="button" className="cly-chip" disabled={index === visibleQuestions.length - 1} onClick={() => setQuestionId(visibleQuestions[index + 1]!.id)}>Next question<ChevronRight size={15} /></button></div>
        </section>
        <p className="mt-4 text-xs leading-5 text-ink-muted">Ask Cly “How am I doing?” for recorded activity across your test sets. Enable testing controls to mark your understanding or use “My progress”. Understanding is your assessment.</p>
        <ClyCompanion key={`${session.profile?.id}:${selected.id}`} handle={companion} questionId={selected.id} questionLabel={`Question ${selected.displayNumber ?? index + 1}`} turnMode={selected.mode} resumeLastDoubtOnOpen={resumeQuestionId === selected.id} provider={health?.provider ?? 'mock'} voices={health?.voices} defaultVoice={health?.voiceName} defaultTeachingStyle={health?.teachingStyle} teachingStyles={health?.teachingStyles} onProgress={setProgress} onBackToDashboard={() => chooseView('dashboard', true)} showProgressControls={health?.mode === 'demo' && showTestingControls} showPreferences={health?.mode === 'demo' && showTestingControls} showSendButton={health?.mode === 'demo' && showTestingControls} />
      </> : null}
      {session?.authenticated && view === 'qa' && !busy ? <Suspense fallback={<p className="rounded-xl border border-line bg-paper p-4 text-sm">Loading QA Revision…</p>}><QaBreakPage /></Suspense> : null}
      {session?.authenticated && session.profile && view === 'room' && !busy ? <>
        <div className="mb-3 flex items-center justify-between gap-3"><p className="text-sm text-ink-2">{session.profile.displayName}</p><button type="button" className="cly-icon-button" onClick={() => void logout()} aria-label="Sign out of test profile" title="Sign out"><LogOut size={16} /></button></div>
        <LearningRoom key={`${session.profile.id}:${resumeQuestionId ?? ''}`} initialVideoId={videoId} onOpenVideo={openVideo} profileId={session.profile.id} health={health} companion={companion} onProgress={setProgress} resumeLastDoubtOnOpen={Boolean(videoId) && resumeQuestionId === `lr-${videoId}`} showTestingControls={showTestingControls} />
      </> : null}
      {session?.authenticated && view === 'practice' && !busy && !questions.length ? <p className="rounded-xl border border-line bg-paper p-4 text-sm">This session has no authorized questions. Open a question from the host website first.</p> : null}
      {session?.authenticated && view === 'practice' && !busy && questions.length > 0 && !visibleQuestions.length ? <p className="rounded-xl border border-line bg-paper p-4 text-sm">No questions in this section. Choose another section or paper.</p> : null}
    </div>
  </main>
}
export default function App() { return <ClyPanelProvider><TestHost /></ClyPanelProvider> }
