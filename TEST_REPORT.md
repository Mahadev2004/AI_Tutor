# Cly tutor verification · 1.6.0

Verified 2 December 2026 on Linux / Node.js 24. This release adds durable, account-specific teaching preferences and learner-labelled explanation feedback. The application adapts its context/instructions; the underlying Gemini model is not retrained. No real API key, provider generation or microphone was used for these checks.

| Check | Result | Scope |
| --- | --- | --- |
| Complete unit and HTTP integration suite | **340 passed, 0 failed, 0 skipped** | 44 new cases since 1.5.0, plus retained maths, voice, conduct, profile, dashboard, access and packaging checks. |
| Learner-memory store | **15 new tests passed** | Additive migration/reopen, account isolation, validation, recent-60 evidence, threshold/topic fallback, label replacement/clear/idempotence, accuracy flags, pause/reset, retry timestamp and account erasure. Included in the full suite. |
| Learning-profile HTTP integration | **9 new tests passed** | Authentication, origin/input checks, rejected forged account selectors, session persistence, saved versus current choices, feedback reaching generation without progress changes, busy-write guard and signed hint reauthorization. Included in the full suite. |
| Fixed memory/feedback prompt composition | **8 new tests passed** | No raw memory-text interpolation; distinct approach guidance; bounded evidence; current request priority; permitted hint context; most recent eligible explanation labels; paused memory exclusion. Included in the full suite. |
| Account-aware Live setup | **6 new tests passed** | Actual local HTTP ticket and authenticated socket flow reaches a simulated Gemini setup with saved settings; updating/pausing memory after ticket creation changes the connection-time snapshot. Question and dashboard scopes are covered. Included in the full suite. |
| Frontend preference behavior | **6 new tests passed** | Rendering and pure default/override behavior, fixed feedback labels, isolated controls and cautious evidence wording. No browser interaction or visual certification is implied. Included in the full suite. |
| Frontend and Next integration typechecks | **Passed** | The supplied adapters compile. The complete Clymber host still needs its own signed-in integration test. |
| Production build | **Passed** | No dependency version changes. Existing bundle-size advisory remains non-blocking. |
| Testing page | **JavaScript syntax passed** | Seventeen manual assessment items include persistence, feedback adaptation, pause/reset and separate accounts. |
| Extracted candidate ZIP | **Passed** | 224 entries; all 223 manifest file sizes/hashes verified with a standard ZIP reader. New runtime modules, UI component and guide present; private environment, runtime records and dependencies excluded. |
| Rebuild from extracted source | **Passed** | Both typechecks/build succeeded and every distribution hash matched. Reused the unchanged installed dependency set. |
| Extracted startup and local acceptance | **16 checks passed** | Ten existing demo/profile/progress/origin checks plus six memory checks: save, separate accounts, re-login, pause, reset retaining progress/pause, and process-restart persistence. No provider inference. |
| Real explanation quality, learning gain and speech quality | **Not measured** | Requires real Gemini interactions, learner feedback and independent check/transfer questions. Mock replies are fixed references. |
| Native Windows, fresh browser interaction and full-site deployment | **Not run** | Local Chromium remains unavailable; cloud access to the local preview was previously rejected by automatic approval review. No alternate browser route was attempted. |

## Account and state review

Memory reads/writes use only the authenticated session user. Preference inputs are fixed enums; the browser cannot submit another student ID or a free-text profile. Generation receives bounded method guidance and counts, not a summary of private chats. Access/hint restrictions are applied independently and are never relaxed by a preference.

Profile controls wait for the authorized companion connection. Requests have abort/generation guards. During reauthorization the profile snapshot is hidden, transient teaching overrides clear, and form drafts are tied to the exact current profile object. A previous account's draft cannot appear while the next profile loads. Successful retry refreshes cached evidence after removing its old method label.

The complete host must still change its existing `refreshKey` or unmount Cly when the authenticated identity changes. The local demo already clears/key-switches companions by profile ID. This source package cannot detect an identity change that the host never communicates.

## What the adaptation establishes

Explicit saved preferences win over an automatically recommended approach. Automatic recommendations use only recent, explicit presentation ratings, with the documented conservative threshold; ordinary thumbs, conversation length and possible-error labels are not positive style evidence. Current instructions take priority over remembered defaults. A recent unclear label asks for a different representation; a possible-error label asks for verification, without treating the report as a proven wrong answer.

Helpful feedback does not mark mastery or correctness. Pausing excludes saved memory and recent-label guidance from the prompt while retaining inspectable records; reset removes these records but preserves pause, chats and progress. Text requests load current account memory; voice takes a fresh snapshot at connection and remains on that snapshot until ended. Arbitrary spoken preferences are not silently persisted.

Software checks prove data flow and state behavior, not that the model always follows its instructions or that students learn better. See [PERSONALISATION.md](docs/PERSONALISATION.md) for manual scenarios and the proposed correctness, clarity and transfer-question measures.

## Release provenance

The tested candidate source matches the final source except for this verification report. The final package records the published GitHub commit/tree, then receives a fresh archive hash/manifest check and source-blob comparison. Use [START_HERE.md](START_HERE.md) and [CHARON_TESTING.md](CHARON_TESTING.md) to test from an extracted folder while preserving your working environment and runtime database.

---

# Historical verification · 1.5.0

Verified 2 December 2026 on Linux / Node.js 24. This release adds conservative typed-conduct checks, common respectful teaching instructions and three teaching-style/voice presets. The Gemini endpoint and configured model names are retained. No real API key, live provider inference or microphone was used for these checks.

| Check | Result | Scope |
| --- | --- | --- |
| Complete unit and HTTP integration suite | **296 passed, 0 failed, 0 skipped** | Includes 32 additional tests since 1.4.3, plus all existing maths, profile, dashboard, transport, permissions and packaging checks. |
| Conduct and recovery integration group | **76 passed** | Local matching, false-positive cases, question/dashboard HTTP rejection without provider calls or new study records, recoverable typed Live notices and continued microphone/playback operation. Included in the full suite. |
| Teaching-style and voice transport group | **25 passed** | Validated style defaults and overrides, text/retry propagation, and actual ticket-to-WebSocket setup against a simulated upstream for question and dashboard. Included in the full suite. |
| Frontend and Next integration typechecks | **Passed** | The supplied adapter contracts compile; the complete Clymber host still needs its own build and integration test. |
| Production frontend build | **Passed** | No dependency versions changed. Existing bundle-size advisory remains non-blocking. |
| Testing page | **Syntax passed** | Fourteen user-assessment items include voice/style comparison and conduct recovery; diagnostics and downloaded test notes include the default style. No new visual browser pass is claimed. |
| Extracted candidate ZIP | **Passed** | 216 entries; all 215 manifest file sizes and SHA-256 hashes matched a standard ZIP reader. New conduct/style runtime modules and guide are included. No private environment, runtime records or dependencies are packaged. |
| Rebuild from extracted source | **Passed** | Both typechecks and build passed; every built distribution hash matched. Reused the unchanged installed dependency set. |
| Extracted local startup and acceptance | **10 checks passed** | Version 1.5.0, Gemini/Charon profile, both question banks, demo accounts, progress/history, account separation and origin protection. Health also exposes strict/Kore, moderate/Charon and soft/Achernar. No provider generation. |
| Real Achernar/Kore/Charon audio, naturalness and spoken conduct | **Not run** | Requires the user's working Gemini key, quota, microphone and actual listening assessment. Mocked setup validates wiring, not voice quality or model adherence. |
| Native Windows, current phone/browser visuals and live Clymber integration | **Not run** | Local Chromium is unavailable and cloud access to the local preview was previously rejected by automatic approval review. No alternate browser access was attempted for this release. Use the included manual checklist and full host build before integration. |

## Behavior established by the tests

- The small local classifier handles high-confidence complete typed insults and obvious keyboard/emoji spam. Valid maths, short replies, quoted vocabulary, Hindi/Hinglish and frustration remain accepted. The shared policy covers broader contextual boundaries and calm study redirection; the local classifier is not comprehensive moderation or a general security boundary.
- Question and dashboard turns and retries validate their owned context and ordinary rate limits before the conduct gate. Rejected typed turns do not invoke the provider, append conversation messages or mark a new doubt. The next genuine question remains possible. Retry checks use the stored original prompt, not an alternate browser-supplied message.
- A rejected typed message in a Live connection sends a recoverable notice without forwarding or saving it, interrupting playback, closing capture or banning the learner. The next typed attempt clears the notice. A notice can remain visible during a subsequent spoken follow-up; it does not prevent that conversation.
- Raw microphone audio still travels directly to Gemini. Spoken conduct depends on the shared instructions, and ordinary saved transcripts may include spoken abuse. This release does not establish pre-inference speech filtering or comprehensive transcript moderation.
- Teaching style and voice identity are separate. Strict/Kore, Moderate/Charon and Soft/Achernar apply to text, retries and Live setup. Strict explicitly forbids humiliation; Soft requests calm, patient explanations. Changing a style chooses its preset voice, and an explicit voice can override it. All styles retain the same account and hint/explanation permissions.
- The original Cly production panel remains clean; the new selector is in optional local testing controls. Hosts can set the initial style/voice through mount props. Cross-device style-preference persistence and custom sample-based voices are not implemented.

## Release and local test

The tested candidate source matches the release source except for this verification report. The final package manifest records the matching published GitHub commit/tree; the release process rechecks the final archive's file hashes and source blob identities. See [CHARON_TESTING.md](CHARON_TESTING.md) and [VOICE_AND_BEHAVIOUR.md](docs/VOICE_AND_BEHAVIOUR.md).

To hear the new voice, run the existing Charon test launcher, enable Show testing controls, choose **Teaching style → Soft**, confirm **Achernar · soft**, then start voice. Compare the same short mathematical doubt with all three styles. Use **Download test notes** to record your assessment; these are QA notes, not automatically generated student revision notes.

---

# Historical verification · 1.4.3

Verified 2026-12-02. This release repairs literal equation-display invocations in assistant transcripts, including the reported train-reservation reply. It retains the working model/voice configuration and existing Cly interface.

| Check | Result | Scope |
| --- | --- | --- |
| Complete unit and HTTP integration suite | **264 passed, 0 failed, 0 skipped** | Existing tutor, profile, dashboard, transport and packaging coverage plus the math-recovery regressions. |
| Exact screenshot and renderer regression tests | **22 passed** | Correct fraction/multiplication, caption, every streaming split, escaped and raw TeX, saved replies, ordinary code/currency, malformed input, cancelled/duplicate equations. These are included in the 264 total. |
| Targeted voice/policy regression group | **63 passed** | Real function events still work; textual recovery never executes tools; cumulative captions, persistence, interruptions, reconnect history, duplicate arrival order and cancellation were exercised with a simulated provider. Included in the full suite. |
| Independent edge-case review | **10 focused assertions passed** | Streaming code fences, interrupted names, more than four known/cancelled signatures, idempotence and unsafe input. |
| Frontend and integration typechecks | **Passed** | Complete host integration still requires the actual website project. |
| Production build | **Passed** | No dependency change; a fresh distribution is included in the ZIP. |
| Extracted candidate archive | **Passed** | 209 ZIP entries and all 208 file hashes verified using a standard ZIP reader. Shared `.mjs` and `.d.mts` files are present; no API key, runtime records or dependencies included. |
| Extracted rebuild | **Passed** | Every distribution hash matched a fresh build from the extracted source. Reused the unchanged installed dependencies. |
| Extracted local startup and acceptance | **10 checks passed** | Version 1.4.3/demo/gemini/Charon; both question banks, demo accounts, saved progress/history, profile separation and origin checks. No provider calls or real key. |
| Fresh visual browser run | **Not completed** | Local Chromium was unavailable and its download was network-blocked. Cloud browser automatic approval review rejected local-preview access. No new visual-browser pass is claimed. |
| Browser regression source | **Added; syntax checked, not executed here** | Simulated streamed screenshot payload, no intermediate protocol text, fraction rendering, saved-chat reopening and phone viewport. |
| Native Windows / real Gemini audio | **Not run here** | Use the updated Charon checklist on the user's working installation. No actual API credentials were used. |

## What changed

- A shared bounded parser recognizes the specific display-call syntax when a model accidentally emits it as text. It validates the contained LaTeX and replaces the wrapper with its caption and a symbolic display expression. It never evaluates JavaScript or invokes a tool.
- The raw cumulative voice transcript is retained internally so a TeX command split across events is handled correctly. Partial wrappers are hidden while streaming; invalid or interrupted final wrappers receive a readable fallback.
- The same recovery runs before Markdown layout for saved replies. It repairs their display without rewriting the old database. Matching actual or cancelled equation cards suppress repeated textual copies.
- Reconnect history receives the normalized assistant representation. Learner text, audio forwarding, account permissions and question context remain on their existing paths.
- Voice instructions require an actual function call and prohibit speaking or writing the invocation syntax. Display recovery cannot change audio that Gemini has already generated, and rendering alone does not establish mathematical correctness.

The source files used for the extracted candidate verification match the final release, apart from this verification report. The release process records the published source tree/commit in `PACKAGE_MANIFEST.json` and verifies every final archive hash again. See [CHARON_TESTING.md](CHARON_TESTING.md) for Question 26 and saved-history checks, and [UPGRADE_NOTES.md](UPGRADE_NOTES.md) for preserving the existing `.env` and runtime folder.

---

# Historical verification · 1.4.2


Reviewed on **2 December 2026**, Linux / Node.js 24.22.3. This release fixes misleading Live error classification and adds an opt-in local setup diagnostic. It does not establish why a particular user's account failed or prove that their live audio connection is restored. No actual Gemini key, live provider request or microphone session was used for this release's checks.

## Current 1.4.2 results

| Check | Result | Scope |
| --- | --- | --- |
| Complete unit and HTTP integration suite | **246 passed, 0 failed, 0 skipped** | Existing tutor/dashboard/profile/packaging tests plus Live error and diagnostic regressions. |
| Frontend + integration typechecks and production build | **Passed** | Same retained interface and updated testing instructions; complete host build remains separate. |
| Error categories | **Passed** | Generic 1008 stays unspecified; numeric codes survive symbolic statuses; explicit key/project denial is recognized; HTTP 400 invalid-key wording differs from malformed setup. Unrecognized reason text is never displayed. |
| Provider error/close races | **Passed** | A received 429, 403 or 400 frame is retained when close/error follows immediately; bounded shutdown and pending progress handling still complete. |
| Setup diagnostic | **8 focused tests passed** | No network by default; explicit connect opt-in; shared production setup; Charon/Puck sequential comparison; status capture, HTTP body drain, timeout/cleanup, secret suppression and missing-key handling. |
| Extracted archive | **Passed** | Standard ZIP reader and all 206 file/manifest integrity checks; no private environment, runtime, dependency or Git data in the archive. |
| Extracted CLI | **Passed with no key** | No-connect output reports configuration only. Explicit comparison reports missing-key for both voices without creating a provider connection. |
| Extracted Charon startup and local acceptance | **10 checks passed** | Health shows 1.4.2/demo/gemini/Charon; existing demo profiles, question banks, progress/history and origin checks run from the extracted package. |
| Dependencies | **Unchanged from 1.4.1** | Extracted smoke reused the exact dependency installation already checked for 1.4.1; no new package dependency was added. |
| Real account/voice diagnosis | **Pending the user's local result** | The reported screenshot collapses several old error paths. Confirmed successful voice yesterday does not identify which of the current paths failed. |
| Native Windows/browser/full website | **Not rerun for 1.4.2** | No launcher or production UI behavior changes in this diagnostic update; earlier results remain historical below. |

The exact models, voice defaults, endpoint and production setup fields are unchanged. Only the internal interpretation and ordering of failure events changed. The new CLI prints authored errors and allowlisted metadata, never raw provider frames/reasons, URLs or the key. Live setup success is distinct from speech output, microphone quality and full conversation success.

Use [VOICE_DIAGNOSTICS.md](docs/VOICE_DIAGNOSTICS.md) to compare the working configuration and run `npm run check:voice -- --connect --compare-voices` locally. The explicit check contacts Gemini and is subject to that project's access and session/rate limits. The default command does not connect.

---

# Historical verification · 1.4.1

Reviewed on **2 December 2026** using Linux and Node.js 24.22.3. Charon was already the default voice. This release adds an explicit isolated Charon test launcher, voice/version diagnostics, transport regressions and a reproducible testing ZIP. The Cly production interface, homepage flow and question capabilities remain in place.

## Historical 1.4.1 results

| Check | Result | What it establishes |
| --- | --- | --- |
| Complete unit and HTTP integration suite | **232 passed, 0 failed, 0 skipped** | Retained tutor/dashboard coverage plus Charon transport, testing profile and archive validation. No real provider inference. |
| Frontend + integration typechecks and Vite build | **Passed** | Both TypeScript configurations compile and the production bundle is generated. The complete Clymber host is not included in this build. |
| Charon selection through the Live transport | **7 new cases passed** | Real local HTTP ticket and WebSocket routes send the intended voice to a simulated Gemini setup for question/homepage sessions. Default Charon, explicit Charon over another default and configured fallback are covered. Signed dashboard voice denial remains enforced. |
| Isolated Charon profile | **5 new cases passed** | Preserves key/models/port/timeouts, chooses Gemini/Charon/demo/loopback, uses its own database, disables preview origins, and rejects conflicting mock or invalid model/port settings. |
| Packaging checks | **Passed** | Independent ZIP directory/CRC extraction, normalized deterministic output, file hashes/modes, required files, fresh-build execution, exclusions, symlinks, blank example credentials and version consistency. |
| Extracted archive integrity | **Passed** | Standard Python ZIP reader accepted the archive and every manifest size/SHA-256 matched. All tracked source files were included along with 66 built files. No private environment, runtime data, dependencies or Git internals were included. |
| Fresh dependency installation | **Passed** | `npm ci --no-audit --no-fund` installed 111 packages in the extracted folder. Internet was required; an earlier offline-only attempt had an incomplete cache. |
| Fresh build from extracted source | **Passed** | After that clean dependency installation, both typechecks and Vite build passed again. All 66 built asset hashes exactly matched the delivered candidate build. |
| Extracted Charon startup + acceptance | **Passed: 10 acceptance checks** | Started the actual Bash Charon launcher with no API key. Health reported 1.4.1 / demo / gemini / Charon. Both question and dashboard voice routes returned the authored missing-key error without a provider call. |
| Extracted mock startup + acceptance | **Passed: 12 acceptance checks** | Normal mock launcher served the built app, reference explanation, profile separation, progress, history and origin protection. Homepage last-doubt metadata and continuation restored the saved question discussion. |
| Test isolation and restart | **Passed** | Charon startup preserved a sentinel `.env` and normal database file. The dedicated test database persisted understanding marks and the demo session across a stop/restart. |
| Test page | **Passed static/HTTP checks** | Inline JavaScript parses; built checklist, question/homepage links and audio worklet are served. Voice/version fields are included in diagnostics and downloaded notes. All twelve user assessments still start untested. |
| Shell/launcher guards | **Passed on Linux** | Bash syntax and copied scripts without executable bits were checked. Node 23/27 rejected, 24/26 accepted in launcher shims; setup failure code propagated. Windows files retain CRLF and preserve setup exit status. |
| Native Windows execution | **Not run** | The batch launchers need the user's Windows smoke test. |
| Browser/microphone and real Gemini voice | **Not run for 1.4.1** | Prior responsive/mock browser checks are historical below. Charon sound, pronunciation, account/model access, latency and teaching quality require the user's actual local voice assessment. |
| Live Clymber deployment | **Not run** | The real progress/notes loaders and full signed-in host build remain integration work. |

The production build reports the existing bundle-size advisory above 500 kB; it completes successfully. Neither setup, packaging nor the automated provider simulations consume Gemini quota. In the extracted acceptance check, real text generation was explicitly skipped; mock explanations were labelled as references.

## Reproduce the Charon test

Follow [CHARON_TESTING.md](CHARON_TESTING.md). Run `setup.bat` then `start-charon-test.bat`, or the corresponding Bash scripts, and open the printed `/test-cly.html` address. Confirm **Default voice: Charon**, then evaluate speech in both the question tutor and homepage. Use Download test notes for your own assessment.

Developers can run `npm test`, `npm run build`, and `npm run package:test`. The ZIP's `PACKAGE_MANIFEST.json` identifies its source commit/tree and file hashes. These source references are supplied by the release process; the generic packager does not authenticate GitHub. Real account access is not inferred from a configured key or successful software test.

---

# Historical verification · 1.4.0

Reviewed on 2 December 2026. This release adds the signed-in homepage overview and last-doubt continuation behind the screenshot's existing closed rail/orb. The rendered preview used explicit mock mode and a separate preview database. No real Gemini request, physical microphone session or deployment to clymber.in was performed.

## Historical 1.4.0 results

| Check | Result | What it establishes |
| --- | --- | --- |
| Unit and HTTP integration suite | **212 passed, 0 failed** | Existing coverage plus dashboard authorization, source validation, separate durable storage, truthful progress, last-doubt selection, session queue, retries and signed voice gates. No external inference. |
| Frontend, integration typechecks and production build | **Passed** | The actual React components and Next.js adapters compile, then Vite produces the bundle. This does not compile the complete Clymber website. |
| Interactive desktop browser flow | **Passed in mock mode** | Closed Need help? entry, actual saved progress, question discussion, newer empty New chat, Back to progress, summary, then Continue restoring the actual prior discussion. |
| Profile isolation and empty state | **Passed in mock mode** | Aditi showed her two discussed questions and last doubt; Rohan showed zero saved discussions, no last doubt and none of Aditi's homepage history. These are demo tutor records, not website scores. |
| Dashboard history and Usage | **Passed in mock mode** | Homepage history contained its progress-summary conversation only. Usage was labelled as recorded activity in Cly home, separate from question chats and billing. |
| Responsive checks | **Passed** | 1440 × 800 and 1366 × 900 desktop frames; inline panels at 390 × 844 and 320 × 740. At 320 px the document client/scroll widths were both 305 px and the panel widths both 271 px. |
| Compact header and dialogs | **Passed** | Your progress fits the 448 px desktop panel; subtitle client/scroll widths were both 86 px. Mobile history opens and Escape closes its dialog without closing the tutor; the composer remains reachable. |
| Console inspection | **No application errors observed** | Inspected browser error records contained only browser-extension metadata errors, not application-origin errors. |
| Visual comparison | **Passed for scoped homepage Cly** | The supplied closed rail reference and rendered closed homepage entry were opened and compared at normalized scale. Original orb/rail assets, geometry and colors are retained. See [design-qa.md](design-qa.md). |
| Playwright browser suite | **Updated; not rerun for 1.4.0** | Added the closed/silent homepage → doubt → newer empty chat → summary → actual resumption regression. Current interactive checks used the cloud browser. |
| Standalone acceptance runner | **Not rerun for 1.4.0** | Current HTTP tests cover new and retained routes. Earlier release results remain historical. |
| Real Gemini teaching and voice | **Not run** | Account/model access, pronunciation, response quality, hardware interruption and latency require a local live-key assessment. Simulated voice tests check routing and policy only. |
| Full Clymber integration | **Not run** | The partial export omits the overall-progress and notes/CMS loaders. Their typed server hooks must be bound and tested in the complete host. |
| Windows launchers | **Not executed on Windows** | This release was checked on Linux with Node.js 24.22.3. |

## Changes verified in 1.4.0

- Homepage opening derives an overview from saved facts without calling a model, starting voice, adding a welcome message or counting a new question doubt. Missing site data is explicitly tutor-only; real zero and partial snapshots are distinct.
- The dashboard bridge reads verified identity and global availability before the installed progress source. It accepts only an empty body/object. Forged client statistics, unexpected fields, stale timestamps and invalid counters are rejected; a failing installed loader does not silently fall back.
- Dashboard tokens grant an explicit context with no question IDs. They cannot read question conversation bodies; question tokens cannot use dashboard routes. The signed voice flag is enforced at ticket issuance and WebSocket upgrade.
- Homepage chats use separate persistent tables. Migration preserves existing question messages, equations, feedback, progress and sessions. Account erasure removes only that learner's records.
- Dashboard text, summary and Live transcript/tool activity do not change question discussion or understanding counts. The Live progress tool keeps labelled website facts and tutor activity separate.
- Last doubt follows the last actual learner TEXT/VOICE question message, excluding summaries, marks, retries, dashboard activity and empty chats. The initial card includes safe metadata, not a previous prompt, answer or solution.
- Continue uses a signed normalized locator and reauthorizes through the existing question bridge. The newly authorized question-open request can select its latest eligible learner-doubt conversation over a newer empty chat. Hint access still filters explanation history. Ordinary opens/New chat are unchanged.
- Dashboard/question opens and logout share one serialized exchange queue. Stale work cannot overwrite a newer context or commit after the verified session changes. The client also cancels pending resume navigation when closed or superseded.
- Dashboard feedback and text retry enforce ownership, eligibility and idempotency. Failed generation leaves the old reply intact and successful replacement does not add a learner turn or question doubt.
- The default local page is Dashboard; existing question/test-paper URLs remain Practice-compatible. The separate test page has a Dashboard/Question selector and retains all twelve manual assessment rows.

The full suite completed all 212 tests without failures, skips or cancellations. The older release checks below document retained coverage; older browser and acceptance results are not counted as fresh runs.

## Retained checks from 1.3.0

- Past chats returns only the current learner's visible, nonempty conversations for the authorized question. Restoring a chat permits a follow-up. Continuing older chat A after creating chat B now makes A the resumed chat; a subsequently created empty chat still takes precedence.
- Helpful/not-helpful feedback persists per assistant message, can be switched or cleared, and does not mark a question understood.
- Retry applies only to the latest completed paired text exchange. Successful generation replaces the assistant reply, clears its old feedback and math, and preserves the original learner message and progress count. Failure preserves the old answer. Idempotency and competing operations are covered.
- Usage counts saved conversations and learner/text/voice messages for the question. In the browser check, a retry kept one learner message and one text reply. These are not API billing or quota measurements.
- Hint-only access filters historical explanation bodies, previews, usage, feedback and retry eligibility. The Next.js bridge now propagates mode to the UI, and an older bridge missing it defaults the client to hint prompts.
- Question/profile abort guards prevent an older request or post-voice reload from overwriting newer state. The existing host header/footer slots remain overrides for the new defaults.
- SQLite adds a nullable feedback column and retry markers without resetting prior data. Account erasure includes the new markers. A durable existing database is covered by the tests.
- The local test host starts with the screenshot-style panel. Progress, preference and extra send controls require **Show testing controls** or `?controls=test`.
- Montserrat is bundled locally with its OFL license. No font CDN request is needed at runtime. The test host's previous 320 px body minimum was removed so a vertical scrollbar cannot cause horizontal overflow at 320 px.
- The managed visual preview explicitly uses a separate mock database and no API key. Preview origins are allowed only under the dedicated mock/development flags; normal production origin checks remain intact.

The 186 tests consist of the previous 174 plus ten saved-chat/control regressions, one connection-mode fallback check and one managed-preview configuration check. The updated browser test file is available for the developer's full local/CI run; no pass count is claimed for that unrun suite.

## Retained coverage from 1.1.0 and 1.2.0

### Direct website content and access

- Host authorization precedes question and material reads. Browser input is only a locator; forged note text, identity and answer fields do not become model context.
- Reviewed QA material comes from the original catalogue loader. A fingerprint mismatch or removed question rejects stale material. CAT option explanations are limited to the question's actual options.
- Hint mode excludes reference answers and explanation-only notes. The host adapter and tutor service both enforce the material access level.
- Changed notes produce a different context identifier when the question reconnects. Source records have explicit limits and conflicting IDs are rejected.
- An unconnected notes source reports `not_configured`. `CLY_REQUIRE_SITE_NOTES=true` fails clearly instead of claiming that notes were loaded.
- The source resolver's user, question and access mode are supplied by the server. Raw source-loader exceptions do not leak to the browser.

### Scientific equation display

- Inline and display LaTeX, dollar delimiters, multiline aligned expressions, fractions, roots, powers, subscripts and scientific notation render symbolically.
- Markdown paragraphs and numbered lists do not split multiline formulas. Currency and code remain ordinary text. Unsupported expressions remain readable.
- KaTeX runs with `trust: false`, bounded expansion and bounded size; accessible MathML accompanies visual output.
- The voice `show_math` tool accepts a bounded expression and optional caption. It does not guess an equation from spoken captions or alter learner progress.
- Equations can arrive before speech and remain attached through partial and final transcripts. Math-only turns and equations accompanying speech are persisted.
- The existing SQLite database gains a `math_json` column without resetting old chats. Reloaded and resumed conversations retain saved equations.
- Interrupted explanations stay marked interrupted. Cancelling an unsaved equation retracts it; late cancellation does not remove already-saved equations from the live view.
- Replayed calls with reordered equivalent JSON fields are idempotent. Invalid equations return a safe tool error while the voice connection stays open.

### Original Cly entry and state

- The panel starts closed and opens through the existing orb entry.
- The open mobile panel hides the edge rail and keeps its idle orb in the header. During voice, transcript space and auto-follow keep the latest equation above the orb and composer.
- The original selected-text handoff is retained. Site defaults use the compact composer; the standalone test shell can opt into extra progress and preference controls.
- The host remains the owner of dashboard panel spacing and feature availability.
- Question connection exchanges are serialized so a delayed previous response cannot replace the current question's cookie. Logout invalidates queued opens.
- Browser checks cover text/math persistence, profile changes, question changes during voice, microphone cleanup on failure and a manual checklist that starts entirely untested.

The 174 automated tests include the 163 checks from version 1.1.0, eight full-paper/reference checks and three added HTTP/session checks. The original 15-question records retain their IDs; the full paper has 68 distinct IDs.

## Uploaded paper review

All 68 source questions, their options and the supplied answer key were imported. All 22 QA and 22 DILR keys agree with independent mathematical/constraint checks. Of 24 VARC references, 21 were reviewed as usable and Q6, Q14 and Q16 remain explicitly flagged for source ambiguity. Their keys are preserved but excluded from the prompt's verified-answer field. See [PAPER_REVIEW.md](docs/PAPER_REVIEW.md) for details and verification limits.

The 30-page PDF is byte-for-byte preserved and covered by a SHA-256 check. Shared reading passages and DILR caselets remain attached to every relevant question. The two tariff charts are supplied as visually checked text tables. Model weights were not trained, and no real provider inference was used to import or test the pack.

Browser inspection also checked the standalone host's closed mobile rail clearance, ensuring long passages and tables stay outside the orb's widest curve. Tables scroll inside their own containers without widening the page. This host spacing change does not redesign the website tutor component.

## Repeating the checks

From the source checkout with Node.js 24:

```bash
npm ci
npm test
npm run typecheck:integration
npm run build
npx playwright install chromium
npm run test:browser
```

`npm run build` includes both standalone and integration typechecking. Playwright may require its documented operating-system dependencies. `CLY_CHROMIUM_PATH` can select an already-installed compatible browser.

For the separate local acceptance runner, start the service in one terminal:

```bash
npm run start:mock
```

Then run this in another:

```bash
node test-cly.mjs
```

The runner writes test activity to the two demo profiles. In Gemini mode it skips paid text generation unless `--live-text` is explicitly passed. That option checks one actual generated reply; it does not grade its correctness. The optional `npm run check:api` metadata probe is separate and was not run using user credentials.

## Manual acceptance before integration

Open `http://localhost:8787/test-cly.html`. Its twelve rows start as **Not tested** and remain under human control. Select a demo profile in the tutor and open the **Chat with Cly** orb. Expand the responsive preview to check desktop/laptop/390 px/320 px layouts. Enable **Show testing controls** outside the panel for explicit understanding marks or language/voice choices.

In the Original 15-question trial, question 1 has reference answer 18. Ask why the repeated difference can be replaced by one variable. For the uploaded full paper, use QA Q47 (99), DILR Q25 (B, 70%) and VARC Q10 (D). Request a precise explanation, then repeat in voice. Verify symbolic expressions, natural speech and persistence. Try an English/Hindi/Hinglish follow-up and interruption. Check that Q6/Q14/Q16 acknowledge their source ambiguity.

On the full website, verify that a change in an authorized hint or note is reflected after reopening the question, and that a learner without answer access cannot obtain hidden solution material. Connect the actual notes source before marking that assessment passed. Test the existing host theme, history/usage controls, active-attempt permissions and account logout there.

## Limits

- The package is not a completed deployment of Clymber's full website. The host-specific auth, theme, feature gates, dashboard-progress loader and note-loader binding still need the real host environment.
- Separate CMS notes are not silently replaced with copied demo notes or public blog articles.
- Figure-based questions still need an authorized text description or a reviewed image adapter.
- The service records this tutor's activity. Homepage Cly can read separately labelled website facts only after its authenticated host loader is bound; it does not infer mastery from a model response.
- SQLite remains a single-process pilot store. Voice sessions retain the configured three-minute default cap and explicit restart behavior.
- Vite reports its advisory large-JavaScript-chunk warning because the main bundle includes the math renderer; the production build succeeds.

See [integration/README.md](integration/README.md) for the host connection, [UPGRADE_NOTES.md](UPGRADE_NOTES.md) for the changes, and [START_HERE.md](START_HERE.md) for local startup.
