# Cly voice tutor 1.1.0 — verification report

Reviewed on 1 December 2026. Automated provider responses were simulated. These checks establish application behavior; they do not grade Gemini's real teaching quality or establish a deployment on clymber.in.

## Results

| Check | Result | What it establishes |
| --- | --- | --- |
| Unit and HTTP integration suite | **163 passed, 0 failed** | Existing account, storage, provider and audio coverage plus website-material authorization, math rendering, equation persistence and connection ordering. No external inference. |
| Frontend typecheck and production build | Passed | The standalone app compiles and builds. `npm run build` also checks the integration files. |
| Next.js integration contract typecheck | Passed | Actual bridge, resolver, wrapper and client connection files compile against explicit host contracts taken from the partial original export; `skipLibCheck` is false. This is not a full website build. |
| Chromium browser suite | **8 passed, 0 failed** | Original closed launcher, desktop/mobile layout, symbolic written replies, saved voice equations, profile separation, microphone cleanup and the separate manual checklist. All model/audio responses are simulated. |
| Standalone acceptance runner | **11 checks passed** | The actual `server/index.mjs --mock` entry point supports the 15 references, saved exchanges, deduplication, explicit progress, summary, profile isolation and origin checks. A temporary local database was used. |
| Desktop/mobile screenshots | Inspected | Formula layout, fractions, aligned steps, inline notation, restored composer and launcher checked at 1440 × 1000 and 390 × 844. |
| Real Gemini text or voice | **Not run** | No user's key or physical microphone was used. Model access, pronunciation, recognition accuracy and latency still need the live local acceptance test. |
| Complete Clymber website build/deployment | **Not run** | The supplied source is a partial export. The live website, authentication stack and CMS were not deployed or tested here. |
| Separate website notes/CMS connection | **Not available in supplied source** | The explicit server hook is tested; an actual authenticated notes loader must be bound in the full website. Question-bank hints, solutions and CAT option explanations are wired. |
| Windows launchers | Not executed on Windows | This revision was verified on Linux with Node.js 24.22.3. |

The browser suite uses Playwright 1.65.1 and Chromium 158.0.8127.0 with a fake microphone, simulated Gemini events and generated PCM audio. A successful simulated voice test does not imply natural speech quality or real API access.

## Coverage added in this revision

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
- The original selected-text handoff is retained. Site defaults use the compact composer; the standalone test shell opts into extra progress and preference controls.
- The host remains the owner of dashboard panel spacing and feature availability.
- Question connection exchanges are serialized so a delayed previous response cannot replace the current question's cookie. Logout invalidates queued opens.
- Browser checks cover text/math persistence, profile changes, question changes during voice, microphone cleanup on failure and a manual checklist that starts entirely untested.

The 163 automated tests consist of the original 120 checks, 4 additional live-relay checks, 8 teaching/math persistence checks, 10 rendering checks, 18 website material/bridge checks and 3 connection/selection checks.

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

Open `http://localhost:8787/test-cly.html`. Its twelve rows start as **Not tested** and remain under human control. Select a demo profile in the tutor and open the **Chat with Cly** orb.

For question 1, whose reference answer is 18, ask why the repeated difference can be replaced by one variable. Request the written symbolic solution, then repeat in voice. Verify the expression is displayed clearly, the spoken explanation is natural, and the equation remains after ending voice and reloading. Try an English/Hindi/Hinglish follow-up and interrupt an explanation.

On the full website, verify that a change in an authorized hint or note is reflected after reopening the question, and that a learner without answer access cannot obtain hidden solution material. Connect the actual notes source before marking that assessment passed. Test the existing host theme, history/usage controls, active-attempt permissions and account logout there.

## Limits

- The package is not a completed deployment of Clymber's full website. The host-specific auth, theme, feature gates and note-loader binding still need the real host environment.
- Separate CMS notes are not silently replaced with copied demo notes or public blog articles.
- Figure-based questions still need an authorized text description or a reviewed image adapter.
- The service records this tutor's activity. It does not import website-wide marks or infer mastery from a model response.
- SQLite remains a single-process pilot store. Voice sessions retain the configured three-minute default cap and explicit restart behavior.
- Vite reports its advisory large-JavaScript-chunk warning because the main bundle includes the math renderer; the production build succeeds.

See [integration/README.md](integration/README.md) for the host connection, [UPGRADE_NOTES.md](UPGRADE_NOTES.md) for the changes, and [START_HERE.md](START_HERE.md) for local startup.
