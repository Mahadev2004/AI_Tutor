import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, LogOut } from 'lucide-react'
import { api, errorMessage, type Health, type Progress, type Question, type Session } from '@/lib/cly-api'
import { ClyCompanion } from '@/components/ai-companion/ClyCompanion'
import { ClyMarkdown } from '@/components/ai-companion/ClyMarkdown'
import { ClyPanelProvider, useClyPanel } from '@/components/ai-companion/cly-panel'

/** A test host around the production Cly component, not a replacement website UI. */
function TestHost() {
  const previewSiteShell = new URLSearchParams(window.location.search).get('preview') === 'site'
  const [health, setHealth] = useState<Health | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [questions, setQuestions] = useState<Question[]>([])
  const [questionId, setQuestionId] = useState('')
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const revision = useRef(0)
  const panel = useClyPanel()
  const init = useCallback(async () => {
    const token = ++revision.current
    setBusy(true); setError(null)
    try {
      const [ready, identity] = await Promise.all([api<Health>('/health'), api<Session>('/session')])
      if (revision.current !== token) return
      setHealth(ready); setSession(identity)
      if (identity.authenticated) {
        const [curriculum, result] = await Promise.all([api<{ questions: Question[] }>('/questions'), api<{ progress: Progress }>('/progress')])
        if (revision.current !== token) return
        setQuestions(curriculum.questions); setQuestionId(current => curriculum.questions.some(question => question.id === current) ? current : curriculum.questions[0]?.id ?? ''); setProgress(result.progress)
      } else { setQuestions([]); setQuestionId(''); setProgress(null) }
    } catch (error) { if (revision.current === token) setError(errorMessage(error)) }
    finally { if (revision.current === token) setBusy(false) }
  }, [])
  useEffect(() => { void init(); return () => { ++revision.current } }, [init])
  async function login(profileId: 'learner-a' | 'learner-b') {
    setBusy(true); setError(null)
    // Unmount the current companion first; its audio and pending requests stop.
    setSession(null); setQuestions([]); setProgress(null)
    try { await api('/demo/login', { method: 'POST', body: { profileId } }); await init() }
    catch (error) { setError(errorMessage(error)); setBusy(false) }
  }
  async function logout() {
    setSession(null); setQuestions([]); setProgress(null); setBusy(true)
    try { await api('/logout', { method: 'POST' }); await init() }
    catch (error) { setError(errorMessage(error)); setBusy(false) }
  }
  const selected = questions.find(question => question.id === questionId)
  const index = questions.findIndex(question => question.id === questionId)
  const status = progress?.items.find(item => item.questionId === questionId)?.status
  return <main className="min-h-screen bg-paper-2 px-4 py-6 text-ink sm:px-8 sm:py-8" style={panel.isOpen ? { marginRight: panel.width === 'wide' ? 784 : panel.width === 'narrow' ? 576 : 448 } : undefined}>
    <div className="mx-auto max-w-4xl">
      <header className="mb-7"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-indigo">Clymber · Cly</p><h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Try your tutor.</h1><p className="mt-2 max-w-xl text-sm leading-6 text-ink-2">A test page for the same Cly panel you’ll use beside a question on your site.</p></header>
      {health ? <section className="mb-5 rounded-2xl border border-line bg-paper px-4 py-3" aria-label="Test environment"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{health.provider === 'mock' ? 'Mock demo · no Gemini calls' : 'Gemini mode · live API calls'}</p><span className="text-xs text-ink-muted">{health.mode === 'demo' ? 'Local test profiles' : 'Website session'}</span></div><p className="mt-1 text-xs leading-5 text-ink-2">{health.provider === 'mock' ? 'Text replies are fixed examples for testing the interface and saved progress. Voice is unavailable in this mode.' : health.keyConfigured ? 'Text and microphone audio are sent to Gemini. A successful voice connection still depends on your key’s model access.' : 'No Gemini key is configured. Add GEMINI_API_KEY to the server’s .env file and restart; text and voice require it.'}</p></section> : null}
      {health?.mode === 'demo' ? <div className="mb-5 flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-line-2 px-4 py-3"><span className="mr-1 text-xs text-ink-muted">Demo profile:</span>{(['learner-a', 'learner-b'] as const).map((id, i) => <button key={id} type="button" className="cly-chip" disabled={busy || session?.profile?.id === id} aria-pressed={session?.profile?.id === id} onClick={() => void login(id)}>{i === 0 ? 'Aditi' : 'Rohan'}</button>)}<span className="min-w-0 text-xs text-ink-muted">Separate test progress. These are not site accounts.</span></div> : null}
      {error ? <div role="alert" className="mb-5 rounded-xl border border-rose bg-rose/40 p-4"><p className="text-sm text-rose-ink">{error}</p><button type="button" className="cly-chip mt-2" disabled={busy} onClick={() => void init()}>Retry connection</button></div> : null}
      {busy ? <p role="status" className="py-6 text-sm text-ink-muted">Loading your test session…</p> : null}
      {!busy && !session?.authenticated ? <section className="rounded-2xl border border-line bg-paper p-6"><h2 className="font-semibold">{health?.mode === 'site' ? 'Open Cly from your signed-in website.' : 'Choose a demo profile to start.'}</h2><p className="mt-2 text-sm leading-6 text-ink-2">{health?.mode === 'site' ? 'The host website must create a verified session before Cly can access the current question and your progress.' : 'Ask a question, mark your understanding, and switch profiles to check that progress stays separate.'}</p></section> : null}
      {session?.authenticated && selected ? <>
        <div className="mb-3 flex items-center justify-between gap-3"><p className="text-sm text-ink-2">{session.profile?.displayName} <span className="text-ink-muted">· {progress?.understood ?? 0} / {progress?.totalQuestions ?? questions.length} marked understood</span></p><button type="button" className="cly-icon-button" onClick={() => void logout()} aria-label="Sign out of test profile" title="Sign out"><LogOut size={16} /></button></div>
        <section className="rounded-[20px] border border-line bg-paper p-5 shadow-sm sm:p-7" aria-label="Current question">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><label className="min-w-0 flex-1 text-xs text-ink-muted">Current question<select aria-label="Current question" value={questionId} onChange={event => setQuestionId(event.target.value)} className="mt-1 block w-full rounded-xl border border-line-2 bg-paper px-3 py-2 text-sm text-ink">{questions.map((question, i) => <option key={question.id} value={question.id}>{question.displayNumber ?? i + 1}. {question.topic}</option>)}</select></label><span className="rounded-full bg-indigo-tint px-3 py-1.5 text-xs font-medium text-indigo">{status === 'understood' ? 'Marked understood' : status === 'needs_review' ? 'Needs review' : status === 'in_progress' ? 'In progress' : 'Not discussed yet'}</span></div>
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-ink-muted">Question {selected.displayNumber ?? index + 1}{selected.slot ? ` · Slot ${selected.slot}` : ''}</p><h2 className="mb-4 mt-2 text-xl font-semibold">{selected.topic}</h2><ClyMarkdown content={selected.stem} className="text-base leading-7" />
          <div className="mt-7 flex justify-between border-t border-line pt-4"><button type="button" className="cly-chip" disabled={index === 0} onClick={() => setQuestionId(questions[index - 1]!.id)}><ChevronLeft size={15} />Previous</button><button type="button" className="cly-chip" disabled={index === questions.length - 1} onClick={() => setQuestionId(questions[index + 1]!.id)}>Next question<ChevronRight size={15} /></button></div>
        </section>
        <p className="mt-4 text-xs leading-5 text-ink-muted">In Cly, choose “My progress” or ask “How am I doing?” The summary covers only activity recorded by this package.</p>
        <ClyCompanion key={`${session.profile?.id}:${selected.id}`} questionId={selected.id} questionLabel={`Question ${selected.displayNumber ?? index + 1} · ${selected.topic}`} provider={health?.provider ?? 'mock'} voices={health?.voices} defaultVoice={health?.voiceName} onProgress={setProgress} showProgressControls={health?.mode === 'demo' && !previewSiteShell} showPreferences={health?.mode === 'demo' && !previewSiteShell} showSendButton={health?.mode === 'demo' && !previewSiteShell} />
      </> : null}
      {session?.authenticated && !busy && !questions.length ? <p className="rounded-xl border border-line bg-paper p-4 text-sm">This session has no authorized questions. Open a question from the host website first.</p> : null}
    </div>
  </main>
}
export default function App() { return <ClyPanelProvider><TestHost /></ClyPanelProvider> }
