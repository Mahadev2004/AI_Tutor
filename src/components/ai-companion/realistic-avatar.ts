import type { SpeechShape } from '../../audio/speech-shape'
export const PORTRAIT_POSES = ['rest','open','wide','round','teeth','slight'] as const
export type PortraitPose = typeof PORTRAIT_POSES[number]
export type PortraitVariant = 'female' | 'kore' | 'charon'
export type PortraitPack = Record<PortraitPose,string>
/** Select only playback-derived poses; silence and bilabial closure return to rest. */
export function portraitPose(shape: SpeechShape, speaking: boolean, paused=false): PortraitPose {
  if (!speaking || paused || !Number.isFinite(shape.jaw) || shape.jaw < .035) return 'rest'
  if (shape.teeth > .65 && shape.jaw < .38) return 'teeth'
  if (shape.round > .62) return 'round'
  if (shape.spread > .68) return 'wide'
  return shape.jaw > .48 ? 'open' : 'slight'
}
/** Register only complete, aligned photographic pose packs. No placeholder URLs. */
export const REALISTIC_PORTRAITS: Partial<Record<PortraitVariant,PortraitPack>> = {}
