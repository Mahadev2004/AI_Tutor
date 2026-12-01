# Cly voice tutor 1.3.0 — verification report

Reviewed on 1 December 2026. The current release aligns Cly with the three supplied website screenshots. Automated provider responses and the interactive browser preview used explicit mock mode. No real Gemini request, physical microphone session or deployment to clymber.in was performed.

## Current release results

| Check | Result | What it establishes |
| --- | --- | --- |
| Unit and HTTP integration suite | **186 passed, 0 failed** | Existing coverage plus conversation lists, per-reply feedback, safe retries, activity counts, restored-chat resume order, hint visibility, ownership, migration and preview configuration. No external inference. |
| Frontend, integration typechecks and production build | **Passed** | `npm run build` checks the standalone TypeScript and the actual integration files, then produces the production bundle. This does not compile the full Clymber website. |
| Interactive desktop browser checks | **Passed in mock mode** | Closed orb, empty starter view, a mathematical reply, feedback, retry, Usage, New chat, saved-chat restoration, continued replies and close/reopen persistence. |
| Responsive browser checks | **Passed** | A 448 px compact panel, the 576 px panel at a 1440 × 800 CSS frame, and inline panels at 390 × 844 and 320 × 740. The small-phone page has no horizontal overflow. |
| Dialog and preview lifecycle checks | **Passed** | Mobile Past chats fits; Escape dismisses its dialog while leaving Cly open. Collapsing the test preview removes the iframe source; reopening reloads a working tutor. This verifies document teardown, not physical audio hardware. |
| Console inspection | **No application errors observed** | The inspected preview log contained browser-extension metadata errors only; these were distinguished from app errors. |
| Visual comparison | **Passed for scoped Cly UI** | Source and implementation panel crops were compared at normalized scale. Original rail/orb geometry, Montserrat, colors, header, starters, message actions and composer were reviewed. See [design-qa.md](design-qa.md). |
| Playwright browser suite | **Updated; not rerun for 1.3.0** | The checked-in suite now includes the new controls. The prior release's 11/11 result is historical, not a current-release pass. Current interactive checks used the cloud browser. |
| Standalone acceptance runner | **Not rerun for 1.3.0** | The prior release recorded 12/12 checks. Its entry-point/data coverage is retained, while the current HTTP suite covers the new service routes. |
| Real Gemini teaching and voice | **Not run** | Recognition, pronunciation, response quality, interruption on physical hardware, model access and latency need the local live-key assessment. |
| Full Clymber deployment and notes/CMS connection | **Not run** | The partial site export does not contain the full authentication, theme or notes/CMS stack. The host contracts compile, but the complete site still needs integration. |
| Windows launchers | **Not executed on Windows** | This release was checked on Linux with Node.js 24.22.3. |

## Changes verified in 1.3.0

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

- The package is not a completed deployment of Clymber's full website. The host-specific auth, theme, feature gates and note-loader binding still need the real host environment.
- Separate CMS notes are not silently replaced with copied demo notes or public blog articles.
- Figure-based questions still need an authorized text description or a reviewed image adapter.
- The service records this tutor's activity. It does not import website-wide marks or infer mastery from a model response.
- SQLite remains a single-process pilot store. Voice sessions retain the configured three-minute default cap and explicit restart behavior.
- Vite reports its advisory large-JavaScript-chunk warning because the main bundle includes the math renderer; the production build succeeds.

See [integration/README.md](integration/README.md) for the host connection, [UPGRADE_NOTES.md](UPGRADE_NOTES.md) for the changes, and [START_HERE.md](START_HERE.md) for local startup.
