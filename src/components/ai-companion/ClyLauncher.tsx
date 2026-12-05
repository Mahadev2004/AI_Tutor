'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ClyOrb } from './ClyOrb'
import type { ClyOrbState } from './cly-orb-state'
import { CLY_PANEL_WIDTHS, useClyPanel } from './cly-panel'
import { cn } from '@/lib/utils'

const ORB_SIZE = 96
const HEADER_ORB_SIZE = 64
const NUDGE_AFTER_MS = 3 * 60 * 1000
export const VOICE_ORB_SIZE = 84
export const VOICE_ORB_GAP = 20
// Reserve the full advisor height below the transcript, clear of the composer.
export const VOICE_ORB_RESERVE = VOICE_ORB_SIZE + VOICE_ORB_GAP + 24

export function ClyLauncher({
  onClick, open = false, docked = true, voiceState = null, voiceConnecting = false,
  composerTop = null, voiceLevelRef, voiceName, voicePaused = false, showHelpLabel = false, className,
}: {
  onClick: () => void; open?: boolean; docked?: boolean; voiceState?: ClyOrbState | null;
  voiceConnecting?: boolean; composerTop?: number | null; voiceLevelRef?: { current: number };
  voiceName?: string; voicePaused?: boolean; showHelpLabel?: boolean; className?: string
}) {
  const { hasAsked, width } = useClyPanel()
  const [mounted, setMounted] = useState(false)
  const [dwellReached, setDwellReached] = useState(false)
  useEffect(() => setMounted(true), [])
  useEffect(() => {
    if (hasAsked) return
    const timer = setTimeout(() => setDwellReached(true), NUDGE_AFTER_MS)
    return () => clearTimeout(timer)
  }, [hasAsked])

  if (!mounted) return null
  const talking = open && Boolean(voiceState)
  // Inline text mode already has a close/avatar button in its own header.
  if (open && !docked && !talking) return null
  const nudging = !open && (showHelpLabel || (dwellReached && !hasAsked))
  const size = talking ? VOICE_ORB_SIZE : open ? HEADER_ORB_SIZE : ORB_SIZE
  const panelWidth = CLY_PANEL_WIDTHS[width].px
  const position = talking
    ? { right: 20, ...(composerTop !== null ? { top: composerTop - VOICE_ORB_GAP - size } : { bottom: 260 }) }
    : open ? { right: panelWidth - 16 - size, top: 44 }
    : { right: 20, bottom: 'calc(20px + env(safe-area-inset-bottom, 0px))' }
  return createPortal(
    <button type="button" data-cly-launcher onClick={onClick} aria-expanded={open}
      aria-label={open ? talking ? 'Cly voice advisor' : 'Close Cly' : nudging ? 'Need help? Chat with Cly' : 'Chat with Cly'}
      className={cn('fixed z-[52] grid place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clymber-600 focus-visible:ring-offset-2', className)}
      disabled={talking} style={{ width: size, height: size, ...position }}>
      <ClyOrb size={size} state={voiceConnecting ? 'thinking' : voiceState ?? (nudging ? 'nudge' : 'idle')} levelRef={voiceLevelRef} voice={voiceName} paused={voicePaused} />
    </button>, document.body,
  )
}
