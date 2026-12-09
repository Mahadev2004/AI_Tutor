# Realistic portrait integration (AI_Tutor only)

This branch adds an optional photographic viseme renderer. It reuses the existing playback-only acoustic shape and opt-in phoneme worker; no additional inference or speech service is required for normal playback. Six aligned photographic expressions (rest, open, slight, wide, round, teeth) are preloaded per configured voice before swapping the cartoon. The selector closes during silence, pause and interruption. Hidden tabs and reduced-motion preference disable animation. Missing or failed photo packs fall back to the existing cartoon.

## Asset gate
The previously generated realistic portraits are not present in this repository. Register complete aligned image sets for Achernar (female), Puck (kore), and Charon (charon) in REALISTIC_PORTRAITS in src/components/ai-companion/realistic-avatar.ts. Store optimized WebP assets under public/ai-companion/realistic/. Pose images must use identical crop, gaze, lighting and identity. The initial rest portraits can be used to derive the other five pose images; they must be visually checked before registration. This is a 2D photographic pose prototype, not a photorealistic neural talking-head model. Do not claim realistic assets are deployed until all three packs are populated and verified.

Run npm test, npm run build:worker, and browser acceptance checks (idle, each voice, speech, pause, interruption, mobile, reduced motion, asset-load failure) before merging. Keep ADR unchanged.
