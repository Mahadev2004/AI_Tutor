# Connect the tutor to the signed-in Clymber user

The standalone package runs by itself for local testing. These files are **integration examples for your complete Next.js website**, not a replacement for its login or question bank. The uploaded Cly export omits the full host app, database and authentication implementation; those dependencies cannot be verified by the standalone build.

## Keep one public origin

Reverse-proxy `/api/cly/*`, including the WebSocket `/api/cly/live`, to this package's Node service. Mount the tutor UI in the host site or serve its built assets through that same public origin. Keep the host's `/api/cly-bridge` route on Next.js. HTTPS is required outside localhost. Do not expose the Node service's loopback demo mode publicly.

Use `CLY_MODE=site` and a real Gemini configuration on the service. Configure the same randomly generated `CLY_SITE_SECRET` on the service and the Next host, and configure `CLY_SITE_ORIGIN` on the host to the exact public origin, for example `https://clymber.in`. The signing secret is separate from `GEMINI_API_KEY`; neither belongs in a `NEXT_PUBLIC_` environment variable. Generate a secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.

## Install the bridge in the full app

1. Copy `nextjs/resolve-cly-question.ts` to `src/lib/cly-tutor/resolve-cly-question.ts` in the complete Clymber repository.
2. Copy `nextjs/bridge-route.ts` to `src/app/(app)/api/cly-bridge/route.ts`.
3. Copy `nextjs/connect-cly.ts` to a client module in the host. Call `connectClyForQuestion` when the learner opens the tutor for a question. Use the returned question ID to select/open that question in the tutor UI. Refresh this bridge when the host changes question or moves from hint to review.
4. Connect the host logout flow to `disconnectCly`. The tutor also expires its own opaque session; closing a tab alone is not logout.
5. Run the host app's own typecheck, auth/entitlement tests and an actual signed-in voice session before deployment.

The concrete resolver supports your existing QA context and submitted CAT QA review context. It calls the exact functions present in the supplied export: `openAiCompanionConversation`, `resolveQaAiCompanionContext`, `resolveCatAiCompanionContext`, `resolveAiCompanionTurnMode`, and `buildAiCompanionProviderEvidencePacket`. Their transitive imports require the full website. `openAiCompanionConversation` preserves the website's availability and entitlement checks; this example does not create a parallel public bypass. It also creates/opens the existing host chat record as normal.

The example deliberately fails on a figure whose contents cannot be represented safely in this text-only adapter, an overlong solution step, an active test, and unsupported VARC/DILR contexts. Add each only with a reviewed authoritative adapter and host tests. Do not accept a browser-provided answer key, correctness flag or profile ID to work around these restrictions.

## Mount the upgraded component without breaking existing callers

The new `ClyCompanion` accepts `questionId`, `questionLabel`, `provider`, optional `voices`, `defaultVoice` and `onProgress`. Your original component accepted a `handle` and a `context` object. They are **not drop-in API replacements**.

For the pilot, install the package's `src/components/ai-companion/` subtree into a separate host namespace such as `src/components/cly-tutor/`. Add its `src/audio/` modules and `src/lib/cly-api.ts`, preserving the host's existing `@/lib/utils` if compatible. Copy `public/audio/pcm16-worklet.js` and `public/ai-companion/cly-orb.png` to those exact public paths. Keep CSS modules next to their components. In the copied `ClyLauncher.tsx`, change its three absolute `@/components/ai-companion/` imports (`ClyOrb`, `cly-orb-state`, `cly-panel`) to the new subtree or equivalent relative imports. Otherwise the copied launcher would use the old panel context. Retain or provide the compatible `@/components/mock-test/MathText`, `@/lib/utils` and `@/lib/brand-tokens` dependencies. Include `katex/dist/katex.min.css` if the host does not already load it, and install the runtime package dependencies if missing.

`nextjs/ClyTutorMount.tsx` shows the new props and the signed profile/question bootstrap. Copy the connection helper to `src/lib/cly-tutor/connect-cly.ts` for its imports to resolve. Replace one old host mount with this component while testing. Refresh or remount it when the host changes the current question, attempt or review state. Mount only one active bootstrap owner: two simultaneous question mounts share the same session cookie and would replace each other's scope. Its `AbortController` prevents an obsolete question lookup from continuing its bootstrap after the mount changes.

The standalone test page's root CSS/theme is a host scaffold. Do not replace the website's global theme with it. Add only the `.cly-chip` / `.cly-icon-button` component utility rules and `.cly-math-display` / `.cly-math-inline` / `.cly-reply` rules from `src/styles.css` as needed. Preserve the site's existing Cly colors and typography. The standalone Tailwind configuration uses RGB-channel variables, while your host may use complete hex colors: if so, restore the launcher's original SVG forms such as `fill="var(--paper, #fff)"` and the equivalent `stroke="var(--line, ...)"`, rather than wrapping those complete color values in `rgb()`. Reconcile utility colors with the host's existing Tailwind theme. The source Cly panel, launcher, orb and CSS modules are retained; the full host's layout and theme still need its normal build and visual check. If the full host already provides `ClyPanelProvider`, wire the updated mount into that provider instead of introducing an unrelated layout owner.

## Identity and reference handling

`getCurrentUser()` is the authority for the learner ID. A server-generated token includes that ID, an optional safe display name, a one-use nonce and a question reference. The service verifies the HMAC and a maximum 120-second token life, then consumes the nonce durably and exchanges it for an opaque `HttpOnly`, `SameSite=Strict` session cookie. Production cookies also use `Secure`.

A signed token is **readable**, not encrypted. The adapter therefore preserves the host's hint/review boundary and omits unrevealed answer keys from hint contexts. The server validates and re-strips hidden answer fields for hint questions. Question IDs bind the content, attempt, version and access mode. Tokens are not put in URL parameters, browser storage or logs.

All account data is keyed by the verified learner ID. Each site session also stores the exact question IDs authorized by that bridge exchange. The HTTP service limits question/conversation access to that session's scope, while the progress summary may describe the user's own previously saved references. WebSocket tickets are additionally checked by the HTTP service and bound to the authenticated session. Every store conversation/message read checks ownership. A name is only a display label; changing it cannot select another user's records.

## What progress means

The tutor records questions discussed, learner turns and explicit “understood / needs review / in progress” choices. It stores transcripts and messages, not microphone audio. It does not infer mastery from a voice response or count time spent as a correct answer. Its summaries cover the references saved in this tutor; they are **not** the learner's entire Clymber history or CAT score.

The host's existing checked verdict can be supplied as reference text for that question. This package does not migrate your QA/mock attempt database or create a second grading authority. To include broader website progress later, add a server-side, read-only adapter with a clearly defined scope rather than letting the model invent it.

## Persistence and deletion

The SQLite database belongs on a persistent volume with filesystem access limited to the service account. Protect backups as student data. The current single-process service is intended for the pilot; separate replicas need shared persistence/session coordination before a multi-instance deployment.

Opaque session tokens are stored only as hashes. Expired sessions and used nonce records are pruned during new session/nonce activity. Conversations and explicit progress persist until you remove the learner's data or delete the local demo database. The store exposes `deleteUserData(userId)` for a trusted account-erasure task; it cascades owned questions, transcripts, progress, replay markers and sessions. Do not expose that utility through an unprotected public route. No API key or raw microphone recording is written to SQLite.
