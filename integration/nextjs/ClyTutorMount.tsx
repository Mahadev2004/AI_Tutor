'use client'
import { useEffect, useState } from 'react'
import { ClyCompanion } from '@/components/cly-tutor/ClyCompanion'
import { ClyPanelProvider } from '@/components/cly-tutor/cly-panel'
import { connectClyForQuestion } from '@/lib/cly-tutor/connect-cly'
import type { ClyQuestionRequest } from '@/lib/cly-tutor/resolve-cly-question'

/**
 * Example replacement for one host mount. Install the new component in its own
 * namespace; its props are different from the original ClyCompanion API.
 * Give this component a key that changes when host question/review state changes.
 */
export function ClyTutorMount({ context, questionLabel, refreshKey = '' }: {
  context: ClyQuestionRequest
  questionLabel: string
  refreshKey?: string
}) {
  const [questionId, setQuestionId] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const locator = JSON.stringify(context)
  useEffect(() => {
    const controller = new AbortController()
    setQuestionId(null); setError(false)
    void connectClyForQuestion(JSON.parse(locator) as ClyQuestionRequest, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setQuestionId(result.questionId) })
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [locator, refreshKey])
  if (error) return <p role="alert">Cly could not verify this question. Reopen it from your signed-in practice page.</p>
  if (!questionId) return <p role="status">Connecting Cly to your profile…</p>
  return (
    <ClyPanelProvider>
      <ClyCompanion
        key={questionId}
        questionId={questionId}
        questionLabel={questionLabel}
        provider="gemini"
        voices={['Charon', 'Puck', 'Kore', 'Aoede', 'Fenrir', 'Zephyr']}
        defaultVoice="Charon"
      />
    </ClyPanelProvider>
  )
}
