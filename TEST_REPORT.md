# Cly voice tutor 1.0.0 — verification report

Reviewed on 1 December 2026. This report separates software verification from the live teaching-quality test that requires your Gemini key and microphone.

## Results

| Check | Result | What it establishes |
| --- | --- | --- |
| TypeScript and production build | Passed | The standalone frontend typechecks and builds into `dist/`. That directory is included in the original ZIP and generated locally for source checkouts. |
| Unit and HTTP integration suite | **120 passed, 0 failed** | Store/auth ownership, scoped website sessions, reply policy, provider parsing, error handling, live relay and frontend audio lifecycle behavior. External model calls were simulated. |
| Chromium browser suite | **6 passed, 0 failed** | Desktop/mobile rendering, saved chat and progress, profile separation, simulated voice through browser capture/WebSocket/audio playback, microphone cleanup, and the manual test page. |
| Separate `test-cly.mjs` runner | **11 checks passed** | A running local mock service supports login, all 15 references, saved explanations, retry deduplication, explicit progress, summaries, history reload, profile separation and origin checks. |
| Extracted ZIP startup | Passed | Installed only the nine runtime packages in a fresh extraction, started the actual `server/index.mjs --mock` entry point, served the prebuilt UI and test page, and passed the same 11-check acceptance runner against `http://localhost:8787`. |
| Desktop/mobile visual inspection | Passed | Inspected 1440 × 1000 desktop and 390 × 844 mobile captures. No horizontal page overflow. Corrected the retained renderer so numbered steps continue correctly across intervening equations. |
| Windows launchers | Reviewed; not executed on Windows | Batch launch/setup paths and quoting were inspected. The verification environment was Linux. |
| Real Gemini text generation | **Not run** | No user API key was supplied. Model-access and quota must be tested on your computer. |
| Real Gemini voice, pronunciation and latency | **Not run** | Browser voice tests used a fake microphone, simulated provider messages and a generated PCM tone. They do not measure recognition accuracy, natural speech or real conversational timing. |
| Full website integration | **Not run** | The attachment is a partial website export. The integration bridge needs the complete website's auth, data, entitlement, question-bank and theme dependencies. |

## Automated coverage

### Identity, saved progress and context

- User ownership is checked for each conversation/message/question access.
- Separate learner profiles cannot load each other's conversations or mutate each other's progress.
- Website tokens are signed, short-lived, consumed once and scoped to authorized question references. Replaying a token, an old scope, a foreign origin or a browser-selected identity is rejected.
- Chats, explicit learning status, session records and nonce replay protection survive a database restart.
- A model reply cannot mark a learner as having understood a question. Summaries use saved facts; summary requests do not increment learning activity.
- Repeating a completed client turn does not generate or save a second exchange.
- Logging out during a pending reply cancels it and prevents a late response from being saved.
- A host-authorized hint remains a hint. Hidden answers are stripped, and only history explicitly marked as hint-only can seed a hint conversation.

### Text and voice

- Written answers use the selected question, bounded history and the direct-answer tutoring rules.
- Invalid, truncated, blocked or oversized provider output produces an error instead of a fabricated saved answer.
- Auth, quota and configuration errors are distinguished without returning raw provider errors or keys to the browser.
- The live relay processes audio and both transcript streams, including combined events and multiple audio parts.
- Interruptions clear scheduled audio; stale events cannot restart playback after Stop.
- Stopping during setup, delayed microphone permission, question changes and component unmount clean up the microphone and sockets.
- Server-owned transcripts are saved once; interrupted assistant output is marked where the interruption is observed.
- Live history, read-only current-user progress lookup, bounded queues and session expiry are covered with simulated protocol events.

The 120-test total comprises 39 store/auth tests, 21 provider/policy tests, 13 HTTP tests, 29 live-relay tests and 18 frontend/audio behavior tests.

## How to repeat the checks

Install Node.js 24 and run from the extracted package:

```bash
npm ci
npm test
npm run build
```

To repeat the real-browser tests, install the Playwright browser once:

```bash
npx playwright install chromium
npm run test:browser
```

On Linux, Playwright may also need its documented OS dependencies. The test config supports `CLY_CHROMIUM_PATH` if a compatible browser is already installed. Verification here used Node 24.22.3, Playwright 1.65.1 and headless Chromium 158.0.8127.0. The fixture is local and replaces every external Gemini response; it does not use a real API key.

For the separate acceptance runner, start the package in one terminal and run this in another:

```bash
node test-cly.mjs
```

It writes activity to the two demo profiles. In real Gemini mode, generation is skipped unless you explicitly pass `--live-text`. That option makes one paid text-generation request and displays a short excerpt; it does not grade the answer's mathematics or teaching quality.

`npm run check:api` is a separate optional model-metadata probe. It was not run with user credentials. Metadata access alone does not establish generation quota or successful live voice.

## Your acceptance test

Open `http://localhost:8787/test-cly.html` after starting the service. The ten assessment rows start as **Not tested**; neither build success nor mock results change them automatically.

Use question 1 first. Its reference answer is **18**. Ask why `b − c` can be treated as one variable, try an English/Hindi/Hinglish follow-up, interrupt a spoken explanation, and ask for your progress. Then test the other 14 questions and mark only the explanations that meet your standard.

Check physical microphone release, speech recognition, mathematical pronunciation, response delay and whether the answer stays on your exact doubt. Generated transcripts are useful context; they are not proof that every corresponding word was played or heard. The explicit understanding choice remains your assessment.

## Practical limits of this pilot

- The demo stores local pilot activity. Website-wide attempts, marks and analytics are not imported.
- The SQLite service is a single-process pilot; multi-instance deployment needs shared persistence and coordination.
- Voice sessions end after 180 seconds by default and require an explicit restart with saved bounded context.
- The browser build has one approximately 527 kB minified JavaScript chunk (about 162 kB gzip), largely including the math renderer. Vite reports its advisory 500 kB threshold; compilation succeeds.
- A valid configuration does not guarantee access to a particular Gemini model. Real API errors are shown; there is no automatic substitution of mock replies.

See `START_HERE.md` for local startup, `docs/ANALYSIS.md` for the source review, and `integration/README.md` before connecting authenticated website users.
