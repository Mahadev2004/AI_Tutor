# Cly tutor: source review and implementation decisions

Reviewed and prepared on **1 December 2026**.

## Outcome

This package retains Cly's website interface and supplies a smaller, independently implemented Gemini tutor backend. It supports text explanations, native voice conversation, related doubts, recorded progress and an on-demand progress summary. It runs separately for local testing and includes a bridge example for the complete Clymber website.

Neither source contains a separately trained “Cly model” or “Mark voice model” to extract. Both applications orchestrate Google models. The work here changes the surrounding application, instructions, audio handling and account integration; it does not shrink Gemini's neural-network weights or retrain a model.

## Sources examined

### The supplied Cly export

Source archive: `cly-code-export-2026-12-01.zip`. Its own README identifies the source as the `clymber-web` repository at commit **`833cc236`**, exported on 1 December 2026. That commit identification comes from the supplied README; the full private repository was not independently fetched.

The review covered the React components, voice hook/worklet, API routes, provider selection, teaching instructions, context/evidence builders, relay, Prisma excerpt and relevant tests. The export explicitly says it is a reading copy. It omits the application's package setup, full authentication, complete Prisma schema/client, student database, question banks, host mounts, design tokens and some shared UI helpers. Therefore it cannot become a runnable standalone application simply by adding an API key and start command.

Key original files were `src/components/ai-companion/ClyCompanion.tsx`, `ClyLauncher.tsx`, `ClyOrb.tsx`, `use-cly-voice.ts`, `src/lib/ai-companion/server.ts`, `voice.ts`, `voice-relay.ts`, `vertex.ts`, `pedagogy.ts`, `evidence-packet.ts`, `modes.ts` and `scripts/cly-voice-relay.ts`.

### Mark-LVII

Reviewed repository: [FatihMakes/Mark-LVII](https://github.com/FatihMakes/Mark-LVII), pinned to **`752ff618a4e6a4bf2e675866b993071d739cfce2`**. The review covered its repository instructions, license, voice session in `main.py`, Gemini helpers, separate speech engines, pipeline adapter and echo handling.

The [LICENSE at that snapshot](https://github.com/FatihMakes/Mark-LVII/blob/752ff618a4e6a4bf2e675866b993071d739cfce2/LICENSE) identifies CC BY-NC 4.0 and expressly excludes commercial use. Consequently this product package does **not** incorporate Mark implementation code, assets, GUI or system prompts. The comparison informed requirements; the new relay was written for Cly from the public Gemini protocol. This package does not grant rights to redistribute Mark under a different license.

## What each original application already did

| Concern | Original Cly export | Reviewed Mark snapshot |
|---|---|---|
| User experience | Question-bound website companion with Cly orb, rail, responsive panel, text and voice | Desktop assistant with Qt interface, avatar and broad computer-control abilities |
| Reasoning | Vertex Gemini text requests with a question evidence packet and teaching instructions | Gemini Live conversation plus one-shot Gemini/provider helpers and tool orchestration |
| Speech recognition | Gemini native audio input, with a separate optional browser recognizer for interim captions | Gemini native audio in its main cloud path; separate faster-whisper/Vosk/provider paths also exist |
| Speech output | Gemini native Live PCM audio | Gemini native Live PCM audio or separately selected TTS providers in alternative pipelines |
| Context | Server-resolved question and answer-access state; recent text exchanges | General memory, assistant identity, large tool list and desktop context |
| Accounts | Existing host `getCurrentUser()` and conversation ownership | Primarily personal desktop configuration and memory |
| Extra features | Diagrams, animations, visual reuse, celebrations, usage/budget UI and broad subject routing | Browser/desktop/files, camera/screenshots, plugins, research agents, reminders, messaging and utilities |

Cly already supplied the more relevant browser foundation. Its voice flow captures and resamples microphone audio, uses a relay, receives transcripts, schedules PCM output and clears playback on interruption. Importing Mark's desktop audio/device/UI stack would add dependencies that do not belong in the website.

Mark's current main microphone callback also suppresses streaming while the assistant speaks; its automatic local voice interruption is intentionally disabled pending hardware testing. That behavior was not adopted. Mark is useful evidence about session handling, but it is not proof that every one of its audio choices would improve Cly.

## Authentication correction: Vertex versus Developer API

The supplied Cly export does **not** simply use a Google AI Studio API key. Its production `vertex` path uses Google Cloud authentication (`GoogleAuth` and Cloud Platform scope), Vertex endpoints and a Vertex Live relay. Its code defaults to `gemini-live-2.5-flash`, while also listing `gemini-3.8-live` as a selectable voice model. The export does not reveal the production database switch or establish which model the live website currently uses.

The new pilot uses the **Gemini Developer API**, with `GEMINI_API_KEY` held by the Node server. This is an explicit provider/authentication change, not a claim that the same key works interchangeably in Vertex. Text and voice requests use the selected Developer API model identifiers. There is no Claude, OpenAI, local Qwen, Whisper or Coqui dependency in this package.

The default configuration is:

| Task | Implementation |
|---|---|
| Written tutoring | `gemini-3.5-flash-lite`, with `gemini-3.8-flash` available as an explicit configuration choice |
| Voice tutoring | `gemini-3.8-live`; `gemini-3.1-flash-live-preview` is an explicit alternative |
| Speech recognition and input captions | Native Gemini Live audio input and `inputAudioTranscription` |
| Spoken output and output captions | Native Gemini Live PCM output and `outputAudioTranscription` |
| Initial voice | Charon; the interface offers the configured supported voice choices |
| Stored progress summary | Application-computed facts; text summaries do not require an extra model call |
| Voice progress summary | An allowlisted read-only function returns the current learner's stored facts to the Live model |

Models and availability can change. The [current 3.8 Live model documentation](https://aistudio.google.com/docs/models/gemini-3.8-live) and [Live capabilities guide](https://aistudio.google.com/docs/live-api/capabilities) were checked for the protocol implemented here. A successful local build does not establish access for a particular API key or project.

## Keep, remove and replace decisions

| Feature or component | Decision | Reason |
|---|---|---|
| Cly orb, launcher rail, panel layout and visual identity | Reuse and adapt the supplied Cly components | Keep the website's companion interface |
| Text composer, math formatting and voice controls | Keep | Required for precise explanations and follow-up doubts |
| Original host font/token imports | Supply standalone fallbacks; preserve actual host theme during integration | Those host values were not included in the export |
| Symbolic equations | Render with KaTeX in written replies and bounded voice equation cards | Version 1.1 adds inline/display formulas, fractions, roots and aligned steps |
| Diagrams, animations and visual generators | Remove from this pilot | Outside the requested small text/voice tutor |
| Host history/usage controls | Retain through explicit host-rendered slots when connected | Their real host APIs are not replaced by invented demo data |
| Mark GUI, avatar, wake word, screen/camera and computer control | Exclude | Unnecessary for a question tutor embedded in a website |
| Mark plugin/task engines, messaging, search and utility tools | Exclude | No supported tutoring operation requires them |
| Separate STT/TTS provider registries | Exclude | The selected native Gemini Live path already supplies these capabilities |
| Browser SpeechRecognition captions | Remove | Use Gemini's authoritative input transcript and avoid duplicate recognition services |
| Vertex relay/authentication | Replace with a small server-side Developer API relay | Enable the requested Gemini key setup without the omitted Google Cloud host stack |
| Repeated compulsory understanding checks | Replace with focused optional clarification | Answer the current doubt directly and expand when requested |
| Browser-submitted assistant transcript at session end | Replace with relay-side persistence | Save each completed voice turn and reduce loss on tab closure |
| General assistant memory | Replace with question-bound recent history and scoped progress lookup | Keep replies relevant and account data separated |

The standalone shell recreates missing host scaffolding; it does not claim pixel-identical fonts or layout across the complete website. Version 1.1 restores the closed orb entry, selected-text handoff, compact composer and shared host panel state. Demo progress/preferences controls are opt-in and are not enabled by the website wrapper. `integration/README.md` explains which components and styles to mount and which host theme must remain authoritative.

## New request and voice flow

The React interface sends an authenticated question-bound request to `/api/cly`. The server obtains the authorized reference, selects hint or explanation mode, builds concise instructions and supplies a bounded recent history. Successful text turns are committed atomically and a repeated client turn ID does not create a second successful turn.

For voice, the authenticated server issues a short-lived, one-use ticket bound to the session, learner and conversation. The browser opens the same-origin WebSocket with that ticket. The backend creates Gemini's upstream connection and owns setup, the system instruction, history, progress lookup and symbolic display tools. Browser messages are limited to bounded audio, text and Stop; the browser cannot send arbitrary Gemini setup or tools.

Audio uses mono PCM16 little-endian at 16 kHz into Gemini and 24 kHz out. Web Audio capture performs actual resampling. The relay waits for `setupComplete`, processes all audio parts and both caption fields, and distinguishes generation completion from the browser's remaining playback queue. The official [WebSocket reference](https://aistudio.google.com/api-reference/live) defines those events.

For ordinary 3.8 Live, the setup omits unsupported thinking configuration and affective-dialog settings. Both functions are blocking: `get_progress_summary` accepts no profile identifier and reads current-user progress; `show_math` validates a short LaTeX expression and displays it beside the spoken explanation. The latter is a local display operation and cannot change learner progress. There are no external action tools, code execution, web searches or desktop operations.

The written reply instructions require symbolic notation. The renderer preserves multiline mathematics before Markdown processing, uses KaTeX with accessible MathML, and shows unsupported formulas as readable text. Live audio captions are not guessed into equations: the model sends the exact expression using `show_math`. Displayed formulas are saved with their assistant turn, included in bounded resumed context, and marked interrupted with that turn when appropriate. Late tool cancellation retracts only unsaved formulas. The additive SQLite migration preserves existing conversations.

Sessions have a three-minute default cap, configurable within the documented package range. This pilot intentionally ends and asks for a restart on a session limit or provider `goAway`; it does not automatically reconnect or promise uninterrupted indefinite audio. Restarting seeds the saved conversation. Google's [session-management guide](https://aistudio.google.com/docs/live-api/session-management) documents longer-session mechanisms; they are not silently implied by this implementation.

## Profile binding and honest progress

The local demo offers two clearly identified test profiles. Website mode disables demo login and mock inference. The supplied Next.js bridge calls the existing host login and question/context functions, then signs a short-lived context token. The service verifies the signature, expiry and one-use nonce and creates an opaque cookie session. User identity is never selected from a browser-provided `userId` field.

Each site session stores the exact authorized question IDs. HTTP conversation/progress writes and voice ticket use enforce that current scope as well as account ownership. Previously stored references can contribute to the same learner's own progress summary, but a narrower new token does not reopen their old answer contexts for tutoring.

Progress records only what this pilot observes:

- Questions actually discussed; opening a panel alone is not a discussion.
- Recorded learner turns/doubts, excluding recognized requests for a progress summary.
- Explicit learner choices: understood, needs review, or in progress.
- Recent activity on saved question references.

“Understood” is a self-report, not an exam result or mastery estimate. No model response automatically marks understanding. Voice transcript generation can precede actual playback, so interrupted assistant captions are marked and are not evidence that the entire answer was heard. Summaries describe the references saved in this tutor, not the learner's entire website or CAT performance.

SQLite provides local persistence. The host's full attempt database is not migrated or queried by this package. The Next.js examples require the full site's authentication, entitlements and source loaders. The concrete adapter covers QA and submitted CAT QA review; unsupported contexts and figure-only questions need a reviewed adapter rather than fabricated content. See `integration/README.md`.

## Website teaching material in version 1.1

The integration resolves the current question through the original website's authorized loaders. In explanation mode, it adds the actual QA catalogue hints and submitted CAT QA option explanations. It verifies the catalogue fingerprint before using additional QA material. Hint mode keeps only already-authorized excerpts. Both text and voice receive the same bounded source records, and content changes create a new tutor context when the question is reconnected.

The supplied export does not contain a separate topic-notes/CMS loader. `site-note-source.ts` therefore exposes a typed server-side connection point instead of claiming to read unavailable notes. Connect the full website's authenticated notes function there; set `CLY_REQUIRE_SITE_NOTES=true` on the website server if that connection is required for rollout. No browser-provided note bank or arbitrary website scraper is used. The integration typecheck verifies the package against explicit contracts from the partial export, not against the complete deployed website.

## Concrete reliability changes

- Stop closes connecting as well as open sockets. Capture and scheduled playback are released when the session/profile/question changes.
- Generation/session guards reject late setup and audio from obsolete connections.
- Provider and browser frame sizes, pending events, audio rate and socket backlogs are bounded.
- An interruption clears playback immediately; old-generation audio is suppressed until its provider turn boundary.
- Final captions bundled with `goAway` are saved before ending the connection.
- Input captions and assistant captions have separate buffers; partial captions are cumulative for display and final records are saved on the server.
- Voice Stop waits for bounded saving before releasing the operation lock. Service shutdown awaits active session cleanup before closing the database.
- Access errors, quota/rate limits and invalid model/session configuration have different safe messages. WebSocket code 1007 is not incorrectly described as proof of a bad API key.
- API keys, upstream error bodies and key-bearing provider URLs are not returned or logged.
- Mock mode is explicit and visibly labelled. It never activates automatically after a Gemini error and does not pretend to test voice.

These changes address observed source weaknesses and testable protocol/state risks. They do not prove that any provider will always produce correct mathematics or that every microphone/accent will be transcribed accurately.

## Validation boundary

The package includes automated tests for the relay, account isolation, progress, replay protection, HTTP behavior and frontend state handling, plus build/type checks and a standalone acceptance test file. `TEST_REPORT.md` records the final executed checks, their results and the limits of what they establish.

**No real Gemini API key, paid inference, API credit balance, physical microphone/speaker or end-to-end audio quality was tested during this work.** Live response quality, latency, Hindi/Hinglish recognition and interruption on the user's laptop must be checked with their configured key and hardware. The full Clymber repository, production login, database and deployment were omitted from the supplied export and were not integration-tested here. The included bridge is concrete source code for that integration, not a claim that the production site has already been modified.

## Source references

- Cly: supplied export README and source paths listed above; original commit identifier `833cc236` as reported by that README.
- Mark: [pinned main.py](https://github.com/FatihMakes/Mark-LVII/blob/752ff618a4e6a4bf2e675866b993071d739cfce2/main.py), [Gemini helpers](https://github.com/FatihMakes/Mark-LVII/blob/752ff618a4e6a4bf2e675866b993071d739cfce2/core/gemini.py), [STT](https://github.com/FatihMakes/Mark-LVII/blob/752ff618a4e6a4bf2e675866b993071d739cfce2/core/stt.py), [TTS](https://github.com/FatihMakes/Mark-LVII/blob/752ff618a4e6a4bf2e675866b993071d739cfce2/core/tts.py), [license](https://github.com/FatihMakes/Mark-LVII/blob/752ff618a4e6a4bf2e675866b993071d739cfce2/LICENSE).
- Gemini: [Live overview](https://aistudio.google.com/docs/live-api), [model](https://aistudio.google.com/docs/models/gemini-3.8-live), [capabilities](https://aistudio.google.com/docs/live-api/capabilities), [WebSocket reference](https://aistudio.google.com/api-reference/live), [endpoint/setup](https://aistudio.google.com/api-reference/live/bidi-generate-content), [sessions](https://aistudio.google.com/docs/live-api/session-management), [tools](https://aistudio.google.com/docs/live-api/tools).
