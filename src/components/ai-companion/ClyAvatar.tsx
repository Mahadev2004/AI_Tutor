'use client'

import { useLayoutEffect, useRef } from 'react'
import { avatarMouthPose, avatarVariant, type MouthPose } from './avatar-mouth'
import type { ClyOrbState } from './cly-orb-state'
import { FEMALE_AVATAR_IMAGE } from './female-avatar-image'

const MOUTHS: Record<MouthPose, string> = {
  closed: 'M45 60 Q50 64 55 60',
  slight: 'M44 60 Q50 58 56 60 Q50 66 44 60Z',
  open: 'M44 59 Q50 57 56 59 Q58 68 50 69 Q42 68 44 59Z',
}

// Aligned to the original lips in the cropped reference (100 x 100 coordinates).
const FEMALE_MOUTHS: Record<MouthPose, string> = {
  closed: '',
  slight: 'M49 81.8 Q55.8 79.8 63 80.8 Q56.6 84.2 49 81.8Z',
  open: 'M48 81.5 Q55.7 78.3 63.5 80.4 Q63 86.5 55.8 86.1 Q51 85.8 48 81.5Z',
}

/** Local portrait; only the mouth path changes, never a video or audio service. */
export function ClyAvatar({ size, state = 'idle', levelRef, voice, paused = false, className }: {
  size: number; state?: ClyOrbState; levelRef?: { current: number }; voice?: string; paused?: boolean; className?: string
}) {
  const mouth = useRef<SVGPathElement>(null)
  const female = avatarVariant(voice) === 'female'
  useLayoutEffect(() => {
    const node = mouth.current
    if (!node) return
    let pose: MouthPose | null = null
    let timer: number | undefined
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    const draw = (next: MouthPose) => {
      if (next === pose) return
      pose = next
      node.setAttribute('d', (female ? FEMALE_MOUTHS : MOUTHS)[next])
      node.setAttribute('fill', next === 'closed' ? 'none' : female ? '#632f32' : '#733d47')
      if (female) node.setAttribute('visibility', next === 'closed' ? 'hidden' : 'visible')
      node.setAttribute('data-mouth', next)
    }
    const sync = () => {
      if (timer !== undefined) window.clearInterval(timer)
      timer = undefined
      draw('closed')
      if (state !== 'speaking' || paused || !levelRef || reduced.matches || document.hidden) return
      const sample = () => draw(avatarMouthPose(levelRef.current, true))
      sample()
      timer = window.setInterval(sample, 50)
    }
    sync()
    if (state === 'speaking' && !paused && levelRef) {
      document.addEventListener('visibilitychange', sync)
      reduced.addEventListener('change', sync)
    }
    return () => {
      if (timer !== undefined) window.clearInterval(timer)
      document.removeEventListener('visibilitychange', sync)
      reduced.removeEventListener('change', sync)
      draw('closed')
    }
  }, [state, paused, levelRef, female])
  return (
    <span aria-hidden="true" data-cly-avatar={female ? 'female' : 'neutral'} data-avatar-state={paused ? 'paused' : state} className={className}
      style={{ display: 'inline-grid', position: 'relative', width: size, height: size, flexShrink: 0, placeItems: 'center', pointerEvents: 'none' }}>
      {female ? (
        <svg width={size} height={size} viewBox="0 0 100 100" style={{ display: 'block', borderRadius: '50%', overflow: 'hidden' }}>
          <image href={FEMALE_AVATAR_IMAGE} width="100" height="100" preserveAspectRatio="xMidYMid slice" />
          <path ref={mouth} d="" data-mouth="closed" fill="none" stroke="#ac6863" strokeWidth="0.7" strokeLinejoin="round" visibility="hidden" />
          <circle cx="50" cy="50" r="48.8" fill="none" stroke={state === 'listening' ? '#7b63d9' : '#d6cef9'} strokeWidth="2.4" />
        </svg>
      ) : (
      <svg width={size} height={size} viewBox="0 0 100 100" style={{ display: 'block' }}>
        <circle cx="50" cy="50" r="48" fill="#eeeaff" stroke={state === 'listening' ? '#7b63d9' : '#d6cef9'} strokeWidth="2" />
        {female ? <path d="M25 73V39C25 19 37 12 50 12c16 0 26 10 26 27v34c-6 8-16 12-26 12S31 81 25 73Z" fill="#302d42"/> : null}
        <path d="M18 85Q23 73 40 70L60 70Q77 73 82 85Q69 96 50 96Q31 96 18 85Z" fill="#6145bf"/>
        <path d="M42 64v10q8 8 16 0V64" fill="#d49a77"/>
        <ellipse cx="32" cy="48" rx="4" ry="6" fill="#e0a783"/>
        <ellipse cx="68" cy="48" rx="4" ry="6" fill="#e0a783"/>
        <path d="M32 34Q32 22 50 22Q68 22 68 34V48Q68 65 50 71Q32 65 32 48Z" fill="#efbd97"/>
        {female ? <path d="M29 43C25 26 34 16 50 16C65 16 73 26 72 42C64 38 60 31 58 26C51 35 40 39 29 43Z" fill="#302d42"/> : <path d="M32 37Q31 21 50 21Q69 21 68 37Q56 31 49 28Q42 35 32 37Z" fill="#444054"/>}
        <path d="M37 43Q41 40 45 42M55 42Q59 40 63 43" fill="none" stroke="#54404b" strokeWidth="1.5" strokeLinecap="round"/>
        <ellipse cx="41" cy="48" rx="2" ry="2.7" fill="#302d42"/>
        <ellipse cx="59" cy="48" rx="2" ry="2.7" fill="#302d42"/>
        <path d="M50 49l-2 6h3" fill="none" stroke="#ba806b" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
        {female ? <><circle cx="31.5" cy="55" r="1.7" fill="#fff4d1"/><circle cx="68.5" cy="55" r="1.7" fill="#fff4d1"/></> : null}
        <path ref={mouth} d={MOUTHS.closed} data-mouth="closed" fill="none" stroke="#733d47" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M39 73l11 9 11-9" fill="none" stroke="#e8e1ff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
        <circle cx="50" cy="86" r="1.5" fill="#e8e1ff"/>
      </svg>
      )}
      {state === 'nudge' ? <span style={{ position: 'absolute', right: size + 6, whiteSpace: 'nowrap', border: '1px solid #d6cef9', background: '#fff', color: '#5036a6', borderRadius: 12, padding: '4px 8px', fontSize: 11, fontWeight: 600 }}>Need help?</span> : null}
    </span>
  )
}
