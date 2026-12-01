import { useCallback, useEffect, useRef, useState } from 'react'
import { ClyVoiceSession, type VoiceEvent, type VoiceState } from '@/audio/voice-session'
import { updateTranscript, type Transcript } from '@/audio/pcm'
import { api, type Progress } from '@/lib/cly-api'

export function useClyVoice({ conversationId, onEnded, onProgress }: { conversationId: string | null; onEnded: () => void; onProgress: (progress: Progress) => void }) {
  const [state, setState] = useState<VoiceState>('idle')
  const [turns, setTurns] = useState<Transcript[]>([])
  const [error, setError] = useState<string | null>(null)
  const levelRef = useRef(0)
  const controller = useRef<ClyVoiceSession | null>(null)
  const callbacks = useRef({ onEnded, onProgress })
  callbacks.current = { onEnded, onProgress }
  const lifetime = useRef(0)
  useEffect(() => {
    const generation = ++lifetime.current
    setState('idle'); setTurns([]); setError(null)
    const valid = () => lifetime.current === generation
    const session = new ClyVoiceSession({
      level: levelRef,
      onState: next => { if (valid()) setState(next) },
      onError: message => { if (valid()) setError(message) },
      onEnd: () => { if (valid()) callbacks.current.onEnded() },
      onEvent: (event: VoiceEvent) => {
        if (!valid()) return
        if (event.type === 'transcript' && (event.role === 'USER' || event.role === 'ASSISTANT') && typeof event.text === 'string') {
          const role = event.role
          setTurns(current => updateTranscript(current, { role, text: event.text as string, final: event.final === true, id: typeof event.id === 'string' ? event.id : undefined, interrupted: event.interrupted === true }))
        } else if (event.type === 'interrupted') {
          setTurns(current => current.map((turn, index) => index === current.length - 1 && turn.role === 'ASSISTANT' ? { ...turn, interrupted: true } : turn))
        } else if (event.type === 'progress' && event.progress && typeof event.progress === 'object') callbacks.current.onProgress(event.progress as Progress)
      },
    })
    controller.current = session
    return () => { ++lifetime.current; session.stop(false); if (controller.current === session) controller.current = null }
  }, [conversationId])
  const start = useCallback((voice: string, language: string) => {
    if (!conversationId) return
    setTurns([]); setError(null)
    void controller.current?.start(() => api<{ wsPath: string }>(`/conversations/${encodeURIComponent(conversationId)}/voice-ticket`, { method: 'POST', body: { voice, language } }))
  }, [conversationId])
  return { state, turns, error, levelRef, start, end: () => controller.current?.stop(), sendText: (text: string) => controller.current?.sendText(text) ?? false, clearTurns: () => setTurns([]), clearError: () => setError(null) }
}
