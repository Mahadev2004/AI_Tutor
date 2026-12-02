# Upgrade to Cly tutor 1.6.0

## New in 1.6.0: account-based explanation preferences

This release adds **Personalise** in the Cly footer and optional method-specific **Explanation feedback** below complete question answers. Saved preferences and recent feedback guide future text replies, retries and new voice sessions. Account identity comes only from the authenticated session. The model is not retrained and no automatic mastery/ability profile is created.

The database adds `cly_learning_profiles` and `cly_learning_feedback` without resetting existing chats, progress or ordinary thumbs. The new feedback is separate: the learner labels the presentation method and helpful/unclear/possible-error outcome. Changes replace a single vote; retries remove the superseded answer's label. Pausing excludes the saved memory from generation and blocks new method ratings. Reset clears preferences and these ratings, keeps chats/progress and preserves a paused state.

Stop the old process. Extract `cly-charon-test-1.6.0` into a new folder and copy your working `.env`. Copy the old `runtime` directory while both servers are stopped if you want to retain the same local accounts and history, and use the same launcher as before. For a source update, run `npm ci` and `npm run build`. Restart, reload with Ctrl+Shift+R and confirm **1.6.0** on `/test-cly.html`. There is no new API key or model requirement.

Update the full companion subtree, shared API types/audio hook and Node service together. A new `ClyLearningPreferences.tsx` is included in that subtree. Frontend controls now omit unselected session overrides so saved defaults can work; host defaults use validated `fallbackTeachingStyle`/`fallbackVoice` fields. An older frontend that always sends Charon/moderate still overrides the account settings. The host must refresh its existing Cly bridge when identity changes. Cross-device persistence requires the same backend database and stable authenticated user ID; this ZIP does not install a native app integration.

See [PERSONALISATION.md](docs/PERSONALISATION.md) for the exact evidence threshold and limits. Personalisation changes how a reply is requested; actual teaching gains and Gemini adherence still require student testing.

## New in 1.5.0: conduct boundaries and teaching styles

The shared policy now asks Cly to respond calmly to abuse, clarify unclear messages and return unrelated requests to the selected question or learner progress. A conservative server check rejects clear abusive/spam typed messages before generation or study-record writes. Rejected typed messages do not ban the learner; the next genuine doubt can continue. Live microphone audio still goes directly to Gemini, so spoken behavior is instruction-based and is not guaranteed to be filtered before inference or transcript storage.

Teaching styles are separate from hint/explanation permissions: **Strict → Kore**, **Moderate → Charon**, **Soft → Achernar**. All three remain respectful. Moderate/Charon is the existing default. In optional testing controls, selecting Soft also selects the soft female Achernar voice; end an active voice session first. An explicit voice selection can override a style's preset. `CLY_TEACHING_STYLE` controls the server default, with an explicit `CLY_VOICE` taking precedence over its voice mapping. The Charon test launcher intentionally still selects Charon; use its testing controls to compare Soft.

Update the Node service, `src/lib/cly-api.ts`, both integration mounts and the Cly component/audio sources together. Website mounts now accept `defaultTeachingStyle="soft"` without adding another panel or exposing the local testing controls. A clean host keeps the existing layout. Sample-based custom voices are a future integration, not a feature of this ZIP.

Stop the old process with Ctrl+C. For source checkouts, preserve your private `.env` and `runtime`, update the source, run `npm ci` and `npm run build`, then restart. For the ZIP, extract `cly-charon-test-1.5.0` into a new folder and copy your working `.env` there. If you want the same test history, copy `runtime` while both servers are stopped and use the same launcher as before. No database reset or migration is required. Reload with Ctrl+Shift+R and confirm **1.5.0** on `/test-cly.html`. See [VOICE_AND_BEHAVIOUR.md](docs/VOICE_AND_BEHAVIOUR.md) and [TEST_REPORT.md](TEST_REPORT.md).

## New in 1.4.3: recover equations in voice transcripts

The reported `\\show_math{caption: ..., latex: ...}` text is a display-protocol leak. The model sometimes places a function-like payload in its transcript instead of calling the declared tool. This release recognizes complete, bounded equation payloads, validates their LaTeX, and renders the caption and symbolic expression. Partial invocation fragments remain hidden while streaming; a final invalid or unfinished payload receives a short equation-unavailable message. It does not infer formulas from ordinary speech or execute transcript content as a function.

Saved replies receive the same correction when displayed, so the original records do not need a destructive rewrite. The voice instructions also explicitly distinguish real function calls from transcript text. Existing structured equation events, hint permissions and interruption handling remain in place.

Stop the old process with Ctrl+C. For an existing source checkout, preserve your private `.env` and `runtime` directory, update the source, run `npm ci` and `npm run build`, then restart the same launcher. For the testing ZIP, extract the entire release into a new folder and copy your working `.env` there. To reopen the same local history, copy the old `runtime` folder while both servers are stopped; use the same launcher as before so it selects the same database. No database reset or migration is required for this fix. Reload the browser with Ctrl+Shift+R and check that `/test-cly.html` reports **1.4.3**.

Keep your working Gemini key, model names and Charon voice. A code update cannot change audio the provider has already generated, but it corrects the displayed and saved equation payload and improves future response instructions.

## Previous upgrade: 1.4.2 accurate Live failure reporting

This corrects diagnostic bugs, not an established account-access cause. Bare WebSocket 1008 is reported as an unspecified session rejection instead of automatically blaming the key. Numeric and symbolic provider status values are recognized, and a received structured provider error is preserved if the transport closes immediately afterward. Browser messages remain authored and contain no raw provider data.

`npm run check:voice` displays safe configuration only. Add `-- --connect` for an explicit setup-only Live connection, or `-- --connect --compare-voices` to compare Charon and Puck under the same model/key. These real connections may count toward session limits, send no learner/audio data, and stop on readiness. See [VOICE_DIAGNOSTICS.md](docs/VOICE_DIAGNOSTICS.md).

The Gemini models, Charon default, setup protocol, UI, voice permissions and databases remain unchanged. Preserve your working `.env` when extracting a fresh testing folder; source updates still require `npm ci` and `npm run build` before restarting.

## Previous upgrade: 1.4.1 explicit Charon testing package

Charon was already the default Gemini voice. The new testing profile makes it easy to check on your laptop without changing your site's configuration. It is available through `start-charon-test.bat`, `bash start-charon-test.sh` or `npm run start:charon-test`. It selects Gemini, demo mode and Charon for that process, binds to loopback, preserves the configured key/models/port/timeouts and stores test activity in `runtime/charon-test.sqlite`. It neither rewrites `.env` nor silently falls back to mock mode. Do not combine it with `--mock`.

The regular launchers keep their existing configuration behavior. Node guards now match the supported `>=24 <27` range, including setup. Windows setup preserves its failure exit code. No database migration or reset is required for this update. Normal `CLY_DB_PATH` data and the dedicated Charon test data remain separate.

The testing page reports the default voice and release version, includes direct links to question/homepage tests with optional controls, and records the chosen configuration in downloaded assessment notes. The production panel and closed homepage rail are unchanged. Both site mounts already select Charon, and signed dashboard voice restrictions remain enforced.

The ZIP includes a fresh production build, source, both question banks, setup/launchers and a file-hash manifest. `npm run package:test` reproduces it with a new build and excludes `.env`, runtime databases, dependencies and repository internals. Extract the release into a new folder and follow [CHARON_TESTING.md](CHARON_TESTING.md). If updating a source checkout, stop the service, preserve your private configuration/data, then run `npm ci` and `npm run build` before restarting.

Transport tests now verify default Charon, explicit Charon and configured fallback choices through HTTP tickets → authenticated WebSockets → outgoing Gemini Live setup for both scopes. These checks use a simulated provider; real audio and account access still need your local test. See [TEST_REPORT.md](TEST_REPORT.md).

## Previous upgrade: 1.4.0 Cly on the signed-in homepage

Cly starts closed behind the screenshot's curved right-edge rail and purple **Need help?** orb. On the homepage, opening it displays actual saved progress and the last doubt the learner discussed. The learner chooses whether to continue that doubt, ask for a summary or make another request. Opening does not start microphone capture, speech or model generation.

The standalone `/` page now opens Dashboard. Practice retains the original 15 questions and uploaded 68-question paper. Existing `?preview=site`, `?controls=test` and `?bank=...` URLs still open Practice; `?view=dashboard` explicitly selects Dashboard. `/test-cly.html` has a Dashboard/Question selector alongside its four responsive preview sizes.

Dashboard conversations use separate tables and scoped endpoints, with the same text/voice, history, feedback and retry controls. They do not create a fake question or increase question-doubt/understanding counts. Existing question records survive the additive SQLite upgrade. Stop the service and back up its database before upgrading, then run `npm ci`, `npm run build` and restart.

The new **`ClyDashboardMount`** uses the website's existing authenticated global Cly availability gate, a server-only progress loader and a dedicated `/api/cly-dashboard-bridge` route. The website export did not contain the overall-progress loader. Bind `site-dashboard-source.ts` to the real host implementation to include that data; until then the overview explicitly describes only activity saved in Cly. An installed loader failure is reported, not silently replaced with fake or stale statistics.

Last-doubt cards show safe metadata, not prior solutions. Newly signed question records carry a normalized resume locator. Continue rechecks current question permissions and uses the freshly authorized question ID; old records without a locator stay summary-only. Dashboard/question opens and logout share the same session-exchange queue.

See [DASHBOARD_INTEGRATION.md](docs/DASHBOARD_INTEGRATION.md) for the added files, mount and loader contract. Update the Node service, frontend and both bridges together. The complete website still needs its own build and signed-in integration test; publishing this repository does not deploy Clymber.

## Previous upgrade: 1.3.0 screenshot alignment

The three supplied website screenshots are now the visual reference for Cly's closed orb, empty panel and conversation view. The update aligns the standalone component's Montserrat typography, bright `#5036ff` violet, learner-message bubbles, starter prompts and header/footer controls. The original curved rail, orb asset, panel widths, breakpoints and desktop/mobile placement remain in use; this does not replace the surrounding Clymber dashboard.

- **Clean default:** progress marks, language/voice selectors and the extra Send button are hidden. The local host has a **Show testing controls** checkbox outside Cly; `/?controls=test` enables the same controls. The older `/?preview=site` link remains clean. Both question banks remain unchanged.
- **Past chats:** restore and continue a saved conversation for the current learner and question.
- **Reply feedback:** save, change or clear helpful/not-helpful feedback. Feedback does not mark the question understood.
- **Try again:** regenerate the latest eligible completed text reply from its saved prompt/context. A successful retry replaces that answer and clears its feedback without adding a learner message or doubt count. A failed retry preserves the existing answer. Voice replies are not replayed or regenerated through this control.
- **Usage:** inspect saved conversation/message counts for the current question. These are not API tokens, billing totals or remaining quota.
- **Host integration:** existing header/footer action slots still replace the new defaults. The bridge now propagates `hint`/`explain` mode to the starter prompts; the wrapper uses hint prompts while unconnected or when an older bridge omits the mode. Server-side authorized context still controls access to solutions.

Open **http://localhost:8787/test-cly.html** after rebuilding. Expand **Preview the website-style Cly panel at desktop and mobile sizes**, then try Desktop **1440 × 800**, Laptop **1366 × 900**, Phone **390 × 844** and Small phone **320 × 740**. The frame uses the same tutor service and saved demo profiles. Check New chat/Past chats, feedback, retry and Usage there before integrating. See [WEBSITE_DISPLAY.md](docs/WEBSITE_DISPLAY.md) for the screenshot scope and host styling notes.

The SQLite upgrade is additive: the store adds `cly_messages.feedback` if missing and creates `cly_reply_retries`. Existing conversations, equations and progress are preserved. Stop the service and back up `runtime/cly.sqlite` before upgrading; no database reset is needed.

This release updates application behavior and presentation. It does not train model weights or deploy changes to the live Clymber website. Mock/software checks do not establish real microphone, Gemini voice or teaching quality.

## Previous upgrade: 1.2.0 uploaded full-paper test

The local host now includes the supplied CAT 2025 Slot I paper, all 68 questions, its answer key, full reading passages, data-set context and original worked explanations. The original 15-question trial remains separate. The paper, section and source-PDF controls belong only to the test host; this update does not replace the deployed Clymber interface.

Update the checkout, run `npm ci` and `npm run build`, then restart the service. Open `http://localhost:8787/?bank=cat2025-slot1-full`, choose a demo profile and select a section. Existing demo sessions receive the new references on refresh, without deleting old conversation/progress records. No database reset is required.

VARC Q6, Q14 and Q16 have explicit source-review notices. The supplied keys are preserved, but these items are not presented as uniquely verified answers. The other 65 questions have reviewed reference explanations. See [PAPER_REVIEW.md](docs/PAPER_REVIEW.md) for provenance, checks and useful test cases.

The runtime supplies only the selected question's passage/data, options and references to each model session. This is not fine-tuning or model-weight training, and no real Gemini inference was run to import the paper. Real speech and teaching quality remain your live test.

The closed mobile rail has reserved space in the standalone host so long passages and tables stay readable. The Cly tutor component and website wrapper retain the existing interface. Version 1.3.0 uses the subsequently supplied website screenshots for the visual alignment described above.

## Previous upgrade: 1.1.0

This release adds website teaching-material adapters and symbolic equation display, while restoring the original closed Cly orb/panel entry. The standalone 15-question host remains available for testing. Updating this repository does not deploy the changes to the live Clymber website.

## Existing local installation

1. Stop the running tutor with **Ctrl+C**. Keep your private `.env` and back up `runtime/cly.sqlite` if it contains conversations you need.
2. Update the checkout or replace the application files with the new release, preserving `.env` and `runtime/`.
3. Use **Node.js 24**, then run:

   ```bash
   npm ci
   npm run build
   ```

4. Start `npm run start:mock` for a key-free interface check, or `npm start` for the configured Gemini service. Windows users can use `start-mock.bat` or `start-cly.bat` after rebuilding.
5. Open **http://localhost:8787**, choose a demo profile and click the **Cly orb at the right edge**. Closed-first remains the default; the panel is not missing. Select **Show testing controls** only when you need the demo's extra progress or preference controls.

Always rebuild after a source update. The launchers only build when `dist/` is absent and cannot detect an outdated existing bundle.

No key change is required solely for this upgrade. Real Gemini requests still depend on the key's model access and quota. Mock mode does not provide real voice or prove Gemini access.

## Equations and stored data

Written explanations now render LaTeX fractions, powers, subscripts, roots and multiline expressions in the existing conversation. Voice can call `show_math` to display the exact symbolic equation while speaking naturally. There is no separate equation dashboard.

The SQLite store automatically adds `cly_messages.math_json` when an older tutor database needs it, alongside the feedback/retry additions in 1.3.0. Text, transcripts and explicit progress remain in the existing database; new voice equation cards are saved with their assistant turn. No destructive database reset is part of this upgrade.

After a real voice response, reopen the conversation and check that its equations remain visible. Also test interruption and End voice. Automated or mock checks do not certify mathematical accuracy, voice quality or whether a real Gemini model reliably invokes the display tool.

## Complete Clymber website

Follow [integration/README.md](integration/README.md) for the full installation table and environment configuration.

Copy the updated component subtree to its separate `cly-tutor` namespace, including `ClyHistoryControls`, `ClyMathText`, `cly-math-segments` and `cly-companion-contract`. Copy the wrapper, audio modules, shared API/math types and public assets. Install **all** bridge helpers: `resolve-cly-question`, `question-bridge`, `site-materials`, `website-question-materials`, `site-note-source` and `connect-cly`, plus the Next.js bridge route. Update the tutor Node service at the same time so the new UI can reach its history, feedback, retry and usage endpoints. An old two-file bridge installation is incomplete for this release.

Use `ClyTutorMount` or its `ClyCompanion` export with the original handle/context entry. Keep the host's selected-text handoff, availability checks and DashboardShell panel provider. The wrapper bridges the existing panel state; it does not introduce another layout owner. The original closed orb, composer and desktop/mobile access stay in place. Extra progress, preferences and send-button controls stay off unless the local tester explicitly enables them.

A mobile overlap correction hides the floating edge rail while the inline panel is open. The orb remains in the header or the existing voice slot, so it does not cover the conversation. Check the layout in the complete site's theme.

The default Past chats and Usage controls now use the tutor service's current learner/question records. The wrapper's slots can replace them with actual host controls, whose dependencies still need to be wired to the host's own records and accounting. This release does not migrate old chat history or billing, automatically include new tutor conversations in old history, or reveal/end an active attempt.

### Material already connected by the adapter

The server binding uses the website's existing question loaders and answer-access modes. It reads authored QA hints/solutions and available CAT QA option explanations after authorization. It does not restrict site questions to the 15 demo IDs. The current reviewed scope is QA practice and submitted CAT QA review, with text-only question evidence.

### Separate notes source still needs the real host loader

The supplied export omitted the notes/CMS implementation. `site-note-source.ts` therefore exports a typed `ClySiteNoteResolver` value that is explicitly `undefined`. Bind it to the actual website's authenticated notes loader and check learner/course permissions there.

Set `CLY_REQUIRE_SITE_NOTES=true` on the **Next.js host** if this connection is required. An unconfigured source then prevents bootstrap; a connected source with no relevant allowed note may still return `question_only`. This flag does not connect a CMS by itself. The integration guide documents the exact input, return shape and excerpt limits.

Materials reload on question bootstrap, reopen or `refreshKey` change. Their content participates in the question version. This makes updated site material available without training the model, but does not continuously refresh an already-open panel.

## Release checks

Run `npm test`, `npm run build` and the local `/test-cly.html` checklist. The repository also includes browser tests and an integration typecheck against contracts from the partial host export. See [TEST_REPORT.md](TEST_REPORT.md) for the checks actually performed and their limits.

The complete website still needs its own build, signed-in access tests, desktop/mobile visual check and a real Gemini text/voice session after the notes loader and proxy are configured. No live Clymber deployment or real Gemini teaching-quality result is claimed by this package.
