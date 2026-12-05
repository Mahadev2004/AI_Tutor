'use client'

import { ClyAvatar } from './ClyAvatar'
import type { ClyOrbState } from './cly-orb-state'

/** Compatibility name for existing Cly mounts. The old liquid-glass renderer is retired. */
export function ClyOrb(props: { size: number; state?: ClyOrbState; levelRef?: { current: number }; voice?: string; paused?: boolean; glow?: boolean; className?: string }) {
  return <ClyAvatar {...props} />
}
