'use client'

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUp, AudioLines, ChartNoAxesColumnIncreasing, Check, RotateCcw, Square, X } from 'lucide-react'
import { api, errorMessage, newTurnId, type ConversationResult, type Message, type Progress, type Provider } from '@/lib/cly-api'
import { cn } from '@/lib/utils'
import { ClyLauncher, VOICE_ORB_RESERVE } from './ClyLauncher'
import { ClyOrb } from './ClyOrb'
import { ClyMarkdown } from './ClyMarkdown'
import { CLY_PANEL_WIDTHS, resolveClyPanelWidth, useClyPanel, useClyPanelRoom } from './cly-panel'
import { useClyVoice } from './use-cly-voice'

/** Cookie-authenticated Cly component. Identity and question access stay on the server. */
export function ClyCompanion({ questionId, questionLabel, provider, voices = ['Aoede'], defaultVoice = 'Aoede', onProgress }: {
  questionId: string; questionLabel: string; provider: Provider; voices?: string[]; defaultVoice?: string; onProgress?: (progress: Progress) => void
}) {
  const [open, setOpen] = useState(true)
  const [docked, setDocked] = useState(false)
  const panel = useClyPanel()
  const room = useClyPanelRoom()
  const width = resolveClyPanelWidth('wide', room)
  const [data, setData] = useState<ConversationResult | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const [language, setLanguage] = useState('auto')
  const [voiceName, setVoiceName] = useState(defaultVoice)
  const [composerTop, setComposerTop] = useState<number | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const footerRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const generation = useRef(0)
  const textAbort = useRef<AbortController | null>(null)
  const progressCallback = useRef(onProgress)
  progressCallback.current = onProgress
  const reportProgress = useCallback((progress: Progress) => { setData(current => current ? { ...current, progress } : current); progressCallback.current?.(progress) }, [])
  const reload = useCallback(async () => {
    if (!data?.conversation.id) return
    const currentGeneration = generation.current
    try {
      const updated = await api<ConversationResult>(`/conversations/${encodeURIComponent(data.conversation.id)}`)
      if (generation.current !== currentGeneration) return
      setData(updated); progressCallback.current?.(updated.progress)
    } catch (error) { if (generation.current === currentGeneration) setError(errorMessage(error)) }
  }, [data?.conversation.id])
  const voice = useClyVoice({ conversationId: data?.conversation.id ?? null, onEnded: () => { void reload() }, onProgress: reportProgress })
  const voiceActive = voice.state !== 'idle'
  const voiceBusy = voice.state === 'starting' || voice.state === 'ending'
  const busy = loading || sending
  const status = data?.progress.items.find(item => item.questionId === questionId)?.status ?? 'not_started'

  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)')
    const sync = () => setDocked(query.matches)
    sync(); query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])
  useEffect(() => { panel.setOpen(open && docked); panel.setWidth(width); return () => panel.setOpen(false) }, [open, docked, width, panel.setOpen, panel.setWidth])

  const load = useCallback(async (newChat = false) => {
    const token = ++generation.current
    textAbort.current?.abort()
    const abort = new AbortController(); textAbort.current = abort
    setLoading(true); setError(null); setPending(null); setSending(false)
    try {
      const result = await api<ConversationResult>('/conversations', { method: 'POST', body: { questionId, newChat }, signal: abort.signal })
      if (generation.current !== token) return
      setData(result); progressCallback.current?.(result.progress)
    } catch (error) { if (generation.current === token && !abort.signal.aborted) setError(errorMessage(error)) }
    finally { if (generation.current === token) setLoading(false) }
  }, [questionId])

  useEffect(() => {
    setData(null); setDraft(''); void load()
    return () => { ++generation.current; textAbort.current?.abort() }
  }, [load])
  useEffect(() => {
    const node = footerRef.current
    if (!node) return
    const measure = () => setComposerTop(node.getBoundingClientRect().top)
    const observer = new ResizeObserver(measure)
    observer.observe(node); measure()
    window.addEventListener('resize', measure); window.addEventListener('scroll', measure, true)
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true) }
  }, [open, docked, voiceActive])
  useEffect(() => { const node = bodyRef.current; if (node) node.scrollTop = node.scrollHeight }, [data?.messages, voice.turns, pending, voice.state])

  async function send(message: string, intent: 'ask' | 'summary' = 'ask', mode?: 'explain' | 'hint') {
    const content = message.trim()
    if (!data || busy || voiceBusy || !content) return
    setError(null); panel.markAsked()
    if (voiceActive) {
      if (voice.sendText(content)) setDraft('')
      else setError('Wait for voice to connect, or end voice and send your question again.')
      return
    }
    const token = generation.current
    const abort = new AbortController(); textAbort.current = abort
    setSending(true); setPending(content)
    try {
      const result = await api<{ messages: Message[]; progress: Progress }>(`/conversations/${encodeURIComponent(data.conversation.id)}/turns`, { method: 'POST', body: { message: content, clientTurnId: newTurnId(), intent, language, ...(mode ? { mode } : {}) }, signal: abort.signal })
      if (generation.current !== token) return
      setData(current => current ? { ...current, ...result } : current)
      progressCallback.current?.(result.progress)
      setDraft(''); voice.clearTurns()
    } catch (error) { if (generation.current === token && !abort.signal.aborted) setError(errorMessage(error)) }
    finally { if (generation.current === token) { setSending(false); setPending(null) } }
  }

  async function mark(status: 'understood' | 'needs_review') {
    if (busy || voiceActive) return
    const token = generation.current
    setError(null)
    try {
      const result = await api<{ progress: Progress }>('/progress', { method: 'POST', body: { questionId, status } })
      if (generation.current === token) reportProgress(result.progress)
    } catch (error) { if (generation.current === token) setError(errorMessage(error)) }
  }
  function close() { voice.end(); setOpen(false) }
  function keyboard(event: KeyboardEvent<HTMLTextAreaElement>) { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(draft) } }
  const row = (role: 'USER' | 'ASSISTANT', text: string, key: string, interrupted = false, live = false) => role === 'USER' ? (
    <div key={key} className="flex justify-end"><div className="max-w-[88%] break-words rounded-2xl rounded-br-md bg-indigo-tint px-3.5 py-2.5 text-sm leading-6 text-ink"><p className="whitespace-pre-wrap">{text}</p></div></div>
  ) : (
    <div key={key} className="cly-reply min-w-0 text-sm leading-6 text-ink"><ClyMarkdown content={text} />{interrupted ? <p className="mt-1 text-xs text-ink-muted">Interrupted. The transcript may include words that did not play.</p> : null}{live ? <span className="sr-only">Live transcript</span> : null}</div>
  )
  const liveIds = new Set(voice.turns.filter(turn => turn.final).map(turn => turn.id))
  const shownMessages = data?.messages.filter(message => !voiceActive || !liveIds.has(message.id)) ?? []
  const currentVoiceTurns = voiceActive ? voice.turns : []
  const panelBody = (
    <div className="relative flex h-full min-h-0 flex-col bg-paper">
      <header className={cn('flex min-h-[88px] items-center gap-2 pr-4', docked ? 'pl-[92px]' : 'pl-4')}>
        {!docked ? <ClyOrb size={46} /> : null}
        <div className="min-w-0 flex-1"><p className="text-[15px] font-semibold text-ink">Cly</p><p className="truncate text-xs text-ink-muted">{questionLabel}</p></div>
        <button type="button" onClick={() => void send('Summarize my progress so far.', 'summary')} disabled={!data || busy || voiceBusy} className="cly-icon-button" title="My progress" aria-label="My progress"><ChartNoAxesColumnIncreasing size={17} /></button>
        <button type="button" onClick={() => { voice.clearTurns(); void load(true) }} disabled={!data || busy || voiceActive || !data.messages.length} className="cly-icon-button" title="New chat" aria-label="New chat"><RotateCcw size={16} /></button>
        <button type="button" onClick={close} className="cly-icon-button" aria-label="Close Cly"><X size={18} /></button>
      </header>
      <div ref={bodyRef} className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pb-5 pt-1" style={voiceActive && docked ? { paddingBottom: VOICE_ORB_RESERVE } : undefined} role="log" aria-label="Conversation with Cly" aria-live="polite" aria-relevant="additions text">
        {loading ? <p role="status" className="text-sm text-ink-muted">Opening Cly…</p> : null}
        {!loading && !data && error ? <button type="button" className="cly-chip" onClick={() => void load()}>Try opening Cly again</button> : null}
        {data && !shownMessages.length && !pending && !currentVoiceTurns.length ? <div className="space-y-3"><div><p className="text-[11px] font-medium uppercase tracking-[0.1em] text-ink-muted">Ask Cly</p><h2 className="mt-1 text-[15px] font-semibold text-ink">What would you like help with?</h2><p className="mt-1 text-sm leading-6 text-ink-2">Ask about this question in English, Hindi or Hinglish. We’ll focus on the step you need.</p></div><div className="flex flex-wrap gap-2"><button className="cly-chip" onClick={() => void send('Explain this question step by step.', 'ask', 'explain')} disabled={busy || voiceBusy}>Explain this question</button><button className="cly-chip" onClick={() => void send('Give me one hint for the first step.', 'ask', 'hint')} disabled={busy || voiceBusy}>Give me a hint</button></div></div> : null}
        {shownMessages.map(message => row(message.role, message.contentMarkdown, message.id, message.interrupted))}
        {currentVoiceTurns.map(turn => row(turn.role, turn.text, turn.id, turn.interrupted, true))}
        {pending ? row('USER', pending, 'pending-user') : null}
        {sending ? <div className="flex items-center gap-2 pl-3" role="status"><ClyOrb size={28} state="thinking" glow={false} /><span className="sr-only">Cly is thinking</span></div> : null}
      </div>
      <footer ref={footerRef} className="space-y-3 border-t border-line bg-paper px-4 pb-4 pt-3">
        {error || voice.error ? <p role="alert" className="rounded-xl bg-rose/50 px-3 py-2 text-[13px] leading-5 text-rose-ink">{error ?? voice.error}</p> : null}
        <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-ink-muted">Your understanding:</span><button className={cn('cly-chip !py-1 !text-xs', status === 'understood' && '!border-indigo/40 !bg-indigo-tint')} aria-pressed={status === 'understood'} disabled={!data || busy || voiceActive} onClick={() => void mark('understood')}><Check size={13} />Understood</button><button className={cn('cly-chip !py-1 !text-xs', status === 'needs_review' && '!border-indigo/40 !bg-indigo-tint')} aria-pressed={status === 'needs_review'} disabled={!data || busy || voiceActive} onClick={() => void mark('needs_review')}>Needs review</button></div>
        <div className="flex items-end gap-1 rounded-2xl border border-line-2 bg-paper py-1.5 pl-3.5 pr-1.5 focus-within:border-indigo/50 focus-within:ring-2 focus-within:ring-indigo/15">
          <textarea ref={inputRef} value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={keyboard} rows={2} maxLength={2000} disabled={!data || busy || voiceBusy} placeholder="Ask Cly about this question" aria-label="Message for Cly" className="min-h-[40px] min-w-0 flex-1 resize-y border-0 bg-transparent px-0 py-1.5 text-base leading-6 text-ink outline-none placeholder:text-ink-muted disabled:opacity-50 md:text-sm" />
          <button type="button" onClick={() => void send(draft)} disabled={!data || busy || voiceBusy || !draft.trim()} aria-label="Send message" className="cly-icon-button mb-0.5"><ArrowUp size={18} /></button>
          <button type="button" onClick={() => { if (voiceActive) voice.end(); else { setError(null); panel.markAsked(); voice.start(voiceName, language) } }} disabled={voiceActive ? voice.state === 'ending' : !data || busy || provider === 'mock'} title={provider === 'mock' ? 'Live voice is available in Gemini mode. The mock demo does not synthesize speech.' : undefined} aria-label={voiceActive ? 'End voice' : 'Talk to Cly'} aria-pressed={voiceActive} className="mb-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-indigo text-paper hover:bg-indigo-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-2 disabled:opacity-35">{voiceActive ? <Square size={15} fill="currentColor" /> : <AudioLines size={17} />}</button>
        </div>
        {voiceActive ? <div className="text-center"><p role="status" className="text-xs text-ink-2">{voice.state === 'ending' ? 'Microphone closed. Saving the conversation…' : voice.state === 'starting' ? 'Connecting voice…' : voice.state === 'speaking' ? 'Cly is speaking. Speak to interrupt.' : voice.state === 'thinking' ? 'Cly is thinking…' : 'Listening. Ask your question.'}</p>{voice.state !== 'ending' ? <p className="mt-1 text-[11px] text-ink-muted">Microphone audio goes to Gemini. End voice closes your microphone.</p> : null}</div> : null}
        {!voiceActive ? <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted"><label>Reply language <select aria-label="Reply language" value={language} onChange={event => setLanguage(event.target.value)} disabled={busy} className="max-w-[130px] rounded border border-line bg-paper px-1 py-1 text-ink"><option value="auto">Match me</option><option value="en">English</option><option value="hi">Hindi / Hinglish</option></select></label>{provider === 'gemini' ? <label>Voice <select aria-label="Gemini voice" value={voiceName} onChange={event => setVoiceName(event.target.value)} disabled={busy} className="max-w-[110px] rounded border border-line bg-paper px-1 py-1 text-ink">{voices.map(name => <option key={name}>{name}</option>)}</select></label> : <span>Demo: live voice unavailable</span>}</div> : null}
        <p className="text-center text-[11px] leading-4 text-ink-muted">Understanding is your own assessment. Ask Cly for your progress summary.</p>
      </footer>
    </div>
  )
  return <>
    {docked ? <ClyLauncher open={open} docked voiceState={voiceActive ? voice.state === 'speaking' ? 'speaking' : voice.state === 'thinking' || voice.state === 'starting' || voice.state === 'ending' ? 'thinking' : 'listening' : null} voiceConnecting={voice.state === 'starting'} voiceLevelRef={voice.levelRef} composerTop={composerTop} onClick={() => open ? close() : setOpen(true)} /> : !open ? <button className="cly-chip my-4" onClick={() => setOpen(true)}><AudioLines size={16} />Open Cly</button> : null}
    {open ? docked ? createPortal(<aside aria-label="Cly" data-ai-companion-panel onKeyDown={event => { if (event.key === 'Escape') close() }} className={cn('fixed bottom-8 right-0 top-8 z-50 flex flex-col overflow-hidden rounded-l-2xl border-l border-line bg-paper shadow-sm', CLY_PANEL_WIDTHS[width].widthClass)}>{panelBody}</aside>, document.body) : <aside aria-label="Cly" data-ai-companion-panel onKeyDown={event => { if (event.key === 'Escape') close() }} className="relative mt-5 flex h-[min(43rem,calc(100dvh-2rem))] min-h-[34rem] w-full flex-col overflow-hidden rounded-[18px] border border-line bg-paper shadow-sm">{panelBody}</aside> : null}
  </>
}
