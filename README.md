# Cly tutor · voice pilot 1.6.0

Cly explains the selected CAT question in text or voice using its supplied question, passage/data and teaching references. The local test host now includes the original 15 QA questions and the uploaded 68-question CAT 2025 Slot I full paper. The separate website adapter uses teaching material authorized by Clymber's backend.

**Start with [START_HERE.md](START_HERE.md).** For an existing installation, read [UPGRADE_NOTES.md](UPGRADE_NOTES.md).

## Personal teaching memory in 1.6.0

**Personalise** in Cly's footer opens account-based teaching preferences: explanation approach, reply language, pace, teaching style and voice. They are saved on the server for the authenticated learner and reused after sign-in. A current request or explicit session choice takes priority. The same profile guides question text, retries, homepage conversations and a new voice session; the underlying Gemini model is not retrained.

Below a completed question answer, **Explanation feedback** lets the learner label the method they are rating and whether it helped, remained unclear or may contain a mistake. A recent unclear/error label guides the next explanation. Over time, a conservative rule chooses between small steps, example first, concept first and concise working using up to 60 recent method-specific ratings. A saved approach always wins over that recommendation. Ordinary thumbs, chat volume and an incorrect-answer report are not treated as proof of mastery or positive evidence for a teaching method.

Students can inspect the recommendation and its evidence count, pause personalisation, or reset this memory while keeping chats and progress. Pausing remains in effect after a reset. No free-text personality profile is inferred from the conversation. See [PERSONALISATION.md](docs/PERSONALISATION.md) for the learning rule, account/device scope, limits and manual tests. The clean orb/panel is retained with a compact footer control and optional feedback expander.

## Respectful teaching styles and soft voice in 1.5.0

Cly now separates **teaching style** from **voice selection**: Strict uses Kore, Moderate uses Charon, and Soft uses Achernar, which Google lists as a soft female voice. Moderate/Charon remains the default. Optional testing controls expose all three styles; choosing a style selects its voice, which can still be overridden. The website mounts accept `defaultTeachingStyle` and `defaultVoice` while keeping the existing clean Cly panel.

All styles keep the same answer-access and conduct rules. Strict is focused and direct, never insulting or humiliating. Soft is patient and calm, with short, manageable explanations. Clear abusive or spam **typed** messages receive a brief, recoverable boundary before a provider request or study-record write. The conservative check permits maths, short follow-ups, quoted vocabulary, Hindi/Hinglish and genuine frustration. Spoken conduct relies on Gemini instructions: raw audio still reaches the provider and spoken captions can be saved. This is not comprehensive speech moderation or an automatic learner-ban system.

To compare the voices, use the existing Charon testing launcher, open **Show testing controls → Teaching style → Soft**, confirm **Achernar**, then start voice. End the current session before changing style. Model names, API endpoint, mathematics recovery and saved records are retained. See [VOICE_AND_BEHAVIOUR.md](docs/VOICE_AND_BEHAVIOUR.md) for test cases, host settings, limitations and the future custom-voice path. Sample-based voice replication is **not** implemented in this release.

## Equation display fix in 1.4.3

Some voice replies wrote a literal `show_math` invocation into the transcript instead of sending a structured equation event. Cly now recovers recognized, valid equation payloads into symbolic mathematics, holds unfinished invocation fragments while streaming, and applies the same display recovery to previously saved replies. Ordinary prose and actual tool events keep their existing paths. The recovery never executes a function from transcript text.

The working Gemini model and Charon configuration are retained. Follow [UPGRADE_NOTES.md](UPGRADE_NOTES.md) to update without resetting your saved conversations, then reproduce the reported train-reservation question using [CHARON_TESTING.md](CHARON_TESTING.md). See [TEST_REPORT.md](TEST_REPORT.md) for what was verified.

## Voice connection diagnostics in 1.4.2

Earlier versions used the same access-denied message for HTTP 401/403 and a generic WebSocket 1008 rejection. This update separates those cases, preserves structured provider errors when a connection closes immediately afterward, and handles symbolic provider statuses correctly. It keeps the existing Gemini models, Charon voice and website permissions.

If voice fails, run `npm run check:voice -- --connect --compare-voices` in your local folder. It compares Charon and Puck using the same model and key, opens at most two setup-only Live sessions, then closes them. It sends no learner data or audio and prints no API key, connection URL or raw provider text. Real setup connections may count toward session/rate limits; successful setup does not establish speech quality. Without `--connect`, the command makes no network request.

See [the voice diagnosis guide](docs/VOICE_DIAGNOSTICS.md). This release improves diagnosis; a screenshot of the old generic message cannot establish the cause of a particular account's failure.

## Charon testing in 1.4.1

Charon remains the default voice for both question and homepage Cly. The new **`start-charon-test.bat`** / **`bash start-charon-test.sh`** launchers start an explicit Gemini/Charon local test, preserve your configured key and models, and use a separate `runtime/charon-test.sqlite` database. They do not rewrite your `.env` or silently substitute mock replies.

The testing ZIP includes a matching prebuilt interface, complete source and **[CHARON_TESTING.md](CHARON_TESTING.md)**. Run `setup.bat`, then `start-charon-test.bat`; open the printed `/test-cly.html` address. **Check connection** now shows the application version and default voice. **Open Charon question test** exposes the optional voice selector while the normal production panel keeps its existing layout.

Seven new transport regressions follow the selected/default voice through HTTP tickets, authenticated WebSockets and the actual outgoing Live setup for both tutor modes. Signed voice permissions still apply. These tests use a simulated upstream; account access and hearing real Charon speech need your local live-key assessment.

Developers can reproduce the ZIP with `npm run package:test`, which builds first and includes a SHA-256 file manifest. See [TEST_REPORT.md](TEST_REPORT.md) for the recorded checks and [UPGRADE_NOTES.md](UPGRADE_NOTES.md) for source updates.

## Homepage Cly in 1.4.0

After student login, Cly uses the same closed curved right-edge rail and purple **Need help?** orb as the supplied website screenshot. Opening it shows a progress overview and the last doubt the learner actually discussed. **Continue last doubt** returns to that question after checking current access; **Back to progress** returns to the homepage conversation. The learner can also ask for a summary, choose what to work on next, or start another request. Opening Cly does not start speech, microphone capture or a model request.

- **Actual records:** the local demo reports activity saved in Cly and clearly labels that scope. The website can supply an authenticated overall-progress snapshot through `site-dashboard-source.ts`. Missing site metrics stay unknown; they are not presented as zeros or as complete website progress.
- **Separate homepage chats:** dashboard conversations, feedback, retries, history and usage have their own storage and API scope. They do not count as question doubts or self-reported understanding.
- **Useful continuity:** the last-doubt card contains the topic, label, time, self-reported status and interrupted-reply state. It does not display an old solution on the homepage. Resuming a website question reauthorizes its saved locator; old records without a safe locator remain summary-only.
- **Same interface:** the orb, curved rail, Cly panel, text/voice controls and symbolic mathematics are shared with question Cly. Homepage access shows **Need help?** immediately; question pages keep their existing behavior.

The local `/` page now opens **Dashboard** after selecting a demo profile. Use **Practice** for the question banks. The existing `/?preview=site`, `/?controls=test` and `/?bank=cat2025-slot1-full` links still open Practice; `/?view=dashboard` explicitly selects Dashboard. `/test-cly.html` includes a Dashboard/Question preview selector at the existing desktop and mobile sizes.

Install `ClyDashboardMount` into the signed-in homepage and bind the real website progress loader using [the dashboard integration guide](docs/DASHBOARD_INTEGRATION.md). The partial website export has no overall-progress implementation, so that binding remains a host integration step. These source changes do not deploy the live Clymber website.

## Screenshot-aligned Cly in 1.3.0

The supplied screenshots now guide the Cly panel: Montserrat typography, the bright `#5036ff` violet, pale learner-message bubbles, the original orb and curved edge rail, and the existing desktop/mobile panel geometry. The panel starts closed and opens beside the current question. The surrounding paper-testing page remains a local test host, not a copy of the complete Clymber dashboard.

- **Clean default panel:** the header shows Cly, `Question N`, Past chats, New chat and Close. The composer keeps the compact text field and voice button. The three explanation starters match the screenshots.
- **Working conversation controls:** Past chats restores this learner's saved conversations for the current question. Helpful/not-helpful feedback is saved and can be changed or cleared. Try again replaces the latest eligible completed text reply without adding another learner message or doubt count.
- **Recorded activity:** Usage shows saved conversation/message counts for the current question. It is not a token meter, billing page or remaining-quota estimate.
- **Optional test controls:** progress marking, language/voice selectors and the extra Send button appear only after selecting **Show testing controls** outside Cly, or opening `/?controls=test`. The older `/?preview=site` URL still opens the clean panel.

The existing 15-question and 68-question test banks are unchanged. The website wrapper preserves the host's panel state, selected-text handoff, permissions and optional header/footer overrides. Hint/explanation mode now reaches the visible starter prompts; an unconnected or older bridge defaults to hint prompts. The server's authorized question context remains the authority for answer access.

## Uploaded full paper, retained from 1.2.0

Choose **CAT 2025 Slot I — full paper** in the **Test paper** selector, or open `http://localhost:8787/?bank=cat2025-slot1-full` after starting the service. Filter by VARC, DILR or QA, open a question and click the original Cly orb.

- **68 source-numbered questions:** 24 VARC, 22 DILR and 22 QA, with options and complete shared passages/data sets.
- **Source fidelity:** the original PDF is included and linked from each question. The two trade charts have accessible numeric tables. The source numbering is preserved, including the cases where the PDF groups reading passages before verbal questions.
- **Reviewed reference explanations:** 65 references are ready for normal explanation checks. VARC **Q6, Q14 and Q16** carry source/key review notices; their supplied keys remain recorded but are not treated as unique verified answers.
- **Separate progress:** the original 15-question IDs, conversations and understanding marks remain. The new paper uses distinct IDs. Existing signed-in demo sessions receive the paper on refresh.

This is a reference-assisted teaching test, not a model-weight training job. Selecting a question supplies its relevant material to the current text/voice request. No fine-tuning, API credit usage or automatic grading is implied by importing the PDF. See [the paper review and suggested tests](docs/PAPER_REVIEW.md).

## Retained from 1.1.0

- **Website teaching material:** the integration reads Clymber's authored QA hints and solutions and available CAT QA option explanations through the website's existing server loaders. Material is refreshed when the question connection is opened or refreshed.
- **Symbolic mathematics:** written explanations render fractions, powers, subscripts, roots and multiline equations with KaTeX. Voice can display an equation in the same conversation through `show_math` while explaining it naturally aloud. Displayed voice equations are saved with the assistant turn.
- **Original Cly access:** the panel starts closed and opens through the original edge-orb launcher on desktop and mobile. The original selected-text “Ask Cly” handoff, panel dimensions, one-line composer, Enter-to-send interaction and mobile inline placement are retained.
- **Host compatibility:** the supplied wrapper accepts the original handle/context entry shape and shares the deployed dashboard's panel state. Optional slots let the host retain its actual history and usage controls.

The supplied website export does not include a separate notes/CMS loader. `integration/nextjs/site-note-source.ts` exposes a typed hook whose value is explicitly `undefined`; the host must bind its own authenticated notes source. Set `CLY_REQUIRE_SITE_NOTES=true` on the **Next.js host** if connection must fail until that source is installed. The existing authored question material is available independently. See [the integration guide](integration/README.md) for the exact files and limits.

This repository update does not deploy changes to the live Clymber website. Full host integration and real Gemini teaching/voice quality still require a signed-in test in that environment.

## Run locally

Use **Node.js 24**. The package accepts Node versions `>=24 <27`.

```bash
npm ci
npm run build
npm run start:mock
```

Open **http://localhost:8787**, choose Aditi or Rohan, then click the **Need help?** orb at the page's right edge. The dashboard panel starts closed. Choose **Practice** to test question explanations. Mock replies are saved examples and do not use Gemini or provide real voice.

For Gemini, stop the mock process, configure the key and start the normal service:

```bash
npm run setup
npm start
```

The setup command uses a hidden terminal prompt and saves the key in the local `.env`. It does not call Gemini or establish model access. On Windows, `setup.bat`, `start-cly.bat` and `start-mock.bat` provide the same entry points. On macOS/Linux, use `bash setup.sh` and `bash start-cly.sh`, or pass `--mock` to the latter.

After pulling source changes, run `npm ci` and **`npm run build` again** before starting. The launchers only create `dist/` when it is missing; an existing build is not an upgrade check.

## What runs where

| Part | Current implementation |
| --- | --- |
| Written explanations | Gemini Developer API; default `gemini-3.5-flash-lite` |
| Speech recognition, transcripts and spoken replies | Gemini Live API; default `gemini-3.8-live` |
| Voice default | `Charon` |
| Tutor server | Node.js 24 with SQLite |
| Local address | `http://localhost:8787` |
| Saved data | `runtime/cly.sqlite` |
| Website material | The host's authorized question/catalogue loaders; optional authenticated notes hook |

Model names are configurable in `.env`. A configured name or key does not establish that the project has access or quota. This path needs no separate Whisper, Coqui, Python or Ollama installation. Claude credits do not pay for Gemini requests.

The original Cly export used Vertex AI and the complete site's dependencies. This service uses the Gemini Developer API. Keep the key on the Node server; text, authorized question/material context and microphone audio are sent to Google in real Gemini mode.

## Question and explanation behavior

The standalone demo contains two independent test sets: the original 15 QA references and the uploaded full paper. Paper/section selectors, demo profiles and source-PDF links belong to this local test host. Site mode receives the current question from the website after login, availability and entitlement checks; it is not restricted to the demo's question IDs.

Replies address the latest doubt, use one method and expand when asked. A hint remains a hint even if the learner requests a full solution. The host's current mode controls which answers, worked steps and source excerpts may enter the prompt. Cly may name a supplied source that supports its explanation; it must not claim to have read unavailable website notes or unrelated course pages.

The supplied production adapter still covers **QA practice and submitted CAT QA review**. The full-paper demo's VARC/DILR support does not automatically extend that host adapter. Website VARC, DILR, active tests and untranscribed figure assets need their own reviewed host context. The uploaded paper's charts are explicitly transcribed, so its local questions have complete text/data evidence.

## Equation display

Written replies use inline `\( ... \)` and display `\[ ... \]` LaTeX. The renderer also accepts `$...$`, `$$...$$` and math-specific code fences, preserves multiline expressions and handles a conservative subset of obvious undelimited expressions. Ordinary prose and currency remain text. It does not convert arbitrary spoken descriptions into guessed equations.

In voice, the model can call `show_math` with the exact LaTeX it is explaining. Cly renders that equation beneath the spoken explanation in the existing conversation. The tool permits at most four concise equations per turn, with bounded LaTeX and captions. KaTeX runs with trust disabled; the backend validates equations, and source markup is not executed as HTML.

Voice equation cards are stored alongside transcripts in SQLite and are restored with the conversation. The store adds the required column when opening an older tutor database. Interrupted and cancelled tool calls are handled separately; a displayed equation is not proof that a learner heard or understood the whole explanation.

## Preserve the deployed interface

The default tutor component has the original closed orb entry, Cly header, Past chats and New chat pills, compact composer, voice button and inline mobile panel. The screenshot alignment retains the existing panel widths, breakpoints, orb size and spacing. Montserrat is served locally in the standalone host; the complete website keeps its own compatible font and theme. See [the website display guide](docs/WEBSITE_DISPLAY.md) for the exact scope.

Additional progress, language/voice and send-button controls are **off by default in both the local test host and site integration**. In the demo, select **Show testing controls** or use `/?controls=test` to enable them. Ask “How am I doing?” at any time for a summary of recorded tutor activity; the extra controls are needed only for explicit understanding marks and preferences.

On narrow screens, the open panel hides the floating edge rail and keeps the orb in the header or existing voice slot, preventing the rail from covering the conversation. This preserves the original access pattern with a mobile overlap correction; it is not a claim of pixel-identical rendering in every host theme.

Use the documented `ClyTutorMount` wrapper for the existing host's `handle`, `context`, `questionLabel`, `refreshKey` and availability props. Keep the site's existing `AiCompanionSelectable` handoff and dashboard provider. The wrapper's panel bridge forwards that same state rather than owning a second panel.

By default, **Past chats** and **Usage** read the tutor service's saved records for the current learner and question. The wrapper's `renderHeaderActions` and `renderFooterActions` can replace these defaults with the host's existing controls. Old host history and billing are not migrated, and new tutor conversations do not automatically appear in the old host history. See the integration guide if those records need a combined view.

## Test before integration

With the server running, open **http://localhost:8787/test-cly.html**. Use the connection and microphone checks, then expand **Preview the website-style Cly panel at desktop and mobile sizes**. Select Desktop **1440 × 800**, Laptop **1366 × 900**, Phone **390 × 844** or Small phone **320 × 740**. Choose a demo profile inside the frame, then click its Cly orb. The frame runs the same service and saved demo profiles; its surrounding page is the local test host. You can also use **Open Cly tutor** for a separate tab. The microphone-permission check opens and immediately closes the microphone without making a model request.

Send one text doubt, toggle the helpful/not-helpful feedback, then choose **Try again** on the latest eligible text reply. The old reply is replaced after a successful retry; saved message counts should not grow. In Gemini mode a retry still makes a new model request and can use quota. Choose **New chat**, open **Past chats** and restore the saved conversation, then continue it. Open **Usage** to check that it describes recorded activity for this question. At 320 px, check that the header controls and composer stay usable.

For question 1, ask for a compact full solution, then ask why `b − c` can be treated as one variable. Check the arithmetic and whether the reply addresses that step. In Gemini mode, ask Cly to display the equation while speaking, interrupt with a correction, and confirm that ending voice releases the microphone. Check that fractions and aligned equations are rendered symbolically and remain visible after reopening the saved conversation.

That question 1 belongs to the **Original 15-question trial**. For the uploaded paper, try QA **Q47 (99 students)**, DILR **Q25 (B, 70%)** and VARC **Q10 (D)**. Ask a follow-up, challenge a step, request a simpler explanation and check the same flow by voice. **Q6/Q14/Q16** should disclose their ambiguity. See [how Cly appears on the real website](docs/WEBSITE_DISPLAY.md); the surrounding test host is not the deployed website UI.

Use the two demo profiles to check separate saved conversations. Enable **Show testing controls** before marking a question understood or choosing language/voice preferences. The checklist's downloaded notes are your assessment; automated tests do not mark the explanations satisfactory.

With the local service running, the separate acceptance runner is:

```bash
node test-cly.mjs
```

It writes test activity to Aditi and Rohan. In Gemini mode it skips generation unless you explicitly pass `--live-text`, which uses quota for one explanation. It does not grade mathematics or microphone quality.

Additional checks:

```bash
npm test
npm run build
npm run typecheck:integration
npx playwright install chromium
npm run test:browser
```

The Chromium installation is needed only for the optional browser test suite. You can instead set `CLY_CHROMIUM_PATH` to an existing compatible Chromium executable.

The integration typecheck uses declared contracts from the partial host export. It checks the real bridge/wrapper files but does not substitute for building the complete Clymber app. Browser tests use simulated model responses. `npm run check:api` is an optional model-metadata probe, not a generation or Live-voice test. See [TEST_REPORT.md](TEST_REPORT.md) for recorded results and limits.

## Profiles, persistence and voice sessions

Aditi and Rohan are local test profiles. Site mode uses the verified Clymber learner ID. Tutor progress describes discussions and explicit “understood / needs review” choices; it is not a CAT score or automatic mastery estimate. Homepage Cly may also use a separately labelled, authorized website snapshot after its host loader is installed. New chat keeps progress.

SQLite stores text/transcripts, displayed equations, reply feedback and progress, not raw microphone audio or the Gemini key. Version 1.4.0 adds separate dashboard tables automatically and preserves existing question conversations and progress. Back up `runtime/cly.sqlite` with the service stopped before upgrading. Keep `runtime/` on persistent storage and outside the public source checkout. Site sessions last 15 minutes; reopen Cly from the signed-in homepage or question page to renew the appropriate scope. Voice sessions end after 180 seconds by default and can be restarted with bounded saved context.

## Common setup problems

| Symptom | What to check |
| --- | --- |
| No panel immediately after login | Click the original Cly edge orb; closed-first is the intended interface. |
| Progress, language or voice selectors are missing | Select **Show testing controls** outside Cly, or open `/?controls=test`; the default panel matches the website screenshots. |
| Node is not found | Install Node.js 24 and reopen the terminal. |
| An old interface still appears after pulling changes | Run `npm ci` and `npm run build`, then restart. |
| Port 8787 is in use | Stop the previous Cly terminal with Ctrl+C. |
| Key configured, but access denied | Check Gemini Developer API key restrictions, project/model access and region. |
| Quota/rate-limit error | Check the Gemini project's quota and retry after the indicated limit resets. |
| Voice unavailable in mock mode | Restart with Gemini configured; mock mode has no real voice. |
| A formula still appears as prose | Ask for the symbolic equation; real voice must invoke `show_math`. Check the transcript and tool result rather than guessing a formula from the words. |
| Site notes are missing | Bind `site-note-source.ts` to the host's authenticated notes loader. With strict notes enabled, an unconfigured source prevents bootstrap. |
| Microphone unavailable | Use localhost for local tests or HTTPS on the deployed host, and allow microphone access. |
| A downloaded test HTML cannot connect | Serve `/test-cly.html` from the tutor; do not open it as a `file://` document. |
| Site session expired/question access changed | Reopen Cly through the signed-in question page. |

Mark-LVII informed the voice interaction review. No Mark source, desktop controls or model weights are included. There is no automatic switch to mock answers after a real API failure, and no automatic retraining from student conversations.
