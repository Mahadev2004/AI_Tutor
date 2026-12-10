# Photographic avatar prototype (AI_Tutor)

The user supplied the three front-facing portraits: Achernar (female), Puck (previously Kore, dark-haired male), Charon (blindfolded white-haired male). Each is an embedded 168px WebP; no additional requests during speech. Existing playback-only acoustic estimator and opt-in phoneme worker feed the photo-calibrated SVG mouth and local jaw deformation. Rest, silence, pause, interrupt, hidden tabs and reduced motion close the mouth. The original liquid-glass orb, 168px advisor and cartoon assets remain intact. This is a lightweight photo-based 2D lip-sync prototype, not a neural talking-head model. Photographic quality and speech synchronization require real-device browser validation; experimental phoneme mode still downloads a large model only on explicit opt-in. ADR is unchanged.

## Texture-preserving follow-up
Removed all synthetic SVG mouth and teeth shapes after user reported a black line. A local, bounded inverse image warp now moves only the original portrait's lip pixels, with bilinear sampling, playback-derived jaw/width/rounding and 30 Hz canvas updates. Exact original embedded portrait is displayed at rest; no new portrait, artificial dark fill, or invented teeth. This cannot synthesize a realistic mouth interior from one closed-mouth image; movement is deliberately subtle. Real-device video validation is still required.

## Articulation experiment
15 phonetic targets (including rest) with IPA mapping, interpolation between adjacent timestamped phonemes, explicit bilabial closure, and stronger independent lip-corner, upper-lip and lower-jaw deformation. Default is still a local acoustic approximation; use ?phonemeLipSync=1 for experimental model inference. The original portrait bytes and all non-avatar features are unchanged. This remains a texture warp, not a generative facial rig: a closed-mouth photo cannot supply actual teeth or mouth interior. No synthetic oval is drawn. Visual quality and model timing/coverage in English/Hindi remain unvalidated.

## Recording-based calibration
Reviewed the supplied 21-second screen recording: lower-lip stretching and repetitive pursing were visible during speech. Reduced vertical displacement coefficients, horizontal narrowing, and acoustic rounding; slowed interpolation to reduce abrupt syllable motion. Keeps the exact bundled portraits and no synthetic mouth interior. This is a conservative calibration, not a replacement for a true audio-driven facial rig. No audio-to-frame alignment measurement or post-change live visual validation has yet been completed.

## 75% motion calibration
At user request, restore geometric displacement to 75% of the pre-calibration articulation coefficients (fc1a15d), preserving the smoother timing and reduced acoustic rounding. Exact portrait assets unchanged. Requires live visual acceptance.

## 68% texture calibration
Reduced motion gain to 68% of fc1a15d coefficients, with additional soft corner anchoring and slightly tighter vertical influence. Replaced bilinear interpolation with locally bounded Catmull-Rom cubic sampling to retain edge detail and avoid overshoot halos. No generated mouth overlay or altered portrait asset. Visual sharpness requires live acceptance; interpolation cannot reconstruct missing mouth interior or original high-resolution detail.

## Mouth interior and crisp rendering (fixes blurry open mouth)
The screen recording showed a blurry pink smear inside the mouth whenever the lips parted. Cause: the warp only stretched existing lip pixels, and a closed-mouth photo has no interior to reveal, so the gap was filled with stretched lip texture; the canvas was also drawn at CSS size, not device resolution.

Now (`portrait-warp.ts`):
- Lip landmarks were re-measured on each 168px portrait (seam row, centre and lip half-width).
- The upper lip lifts and the lower lip and jaw drop as layers (moved, not stretched); the chin follows the jaw and motion fades out before the nose and neck.
- The gap between the lips is drawn procedurally: a warm, dim cavity (never flat black), a soft ivory upper-teeth band tucked under the upper lip, and a muted tongue in wide vowels. Its edges are about one portrait pixel soft, matching the photo, so it never looks pasted on.
- A barely parted mouth starts from the photo's own lip-seam colour and darkens gradually as the jaw opens, so there is no hard dark line (the earlier SVG-mouth complaint).
- Rest and bilabial closure (P/B/M) return the exact original pixels.
- `warpPortrait` returns the dirty rectangle; `ClyAvatar` renders at device pixel ratio (capped at 3x) with high-quality smoothing and redraws only that rectangle.

Still a 2D photo rig, not a neural talking head. Teeth and tongue are stylised, and the result needs live acceptance on real devices.

## Cartoon rollback
Restored the approved illustrated characters and pre-photographic audio-driven animation from 93b30b8 at the user's request. Photographic assets and experimental warp code remain archived in the repository but are not used by the active avatar renderer. Doubt log and unrelated features are preserved.
