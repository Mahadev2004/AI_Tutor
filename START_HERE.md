# Start here · Cly voice tutor 1.6.0

Use Node.js 24 to test the screenshot-aligned Cly orb/panel, the signed-in homepage flow, the original 15 questions, the uploaded 68-question full paper, symbolic equations and Gemini voice locally. Version 1.6.0 adds account-based teaching preferences and learning from explicit explanation feedback. It retains the three voices/styles, conduct rules, working Gemini models, equation fixes, **Charon testing launcher** and voice diagnostics. The homepage overview and last-doubt continuation remain behind the same **Need help?** orb. Follow **[CHARON_TESTING.md](CHARON_TESTING.md)** for a local run and [PERSONALISATION.md](docs/PERSONALISATION.md) for the memory test. The website integration files load authorized Clymber data after they are installed in the complete host app.

## Windows: first run

1. Install **Node.js 24** from **https://nodejs.org/**, including npm, then reopen the terminal.
2. Extract the complete testing ZIP into a **new folder**, or clone the repository. Stop any old Cly server with **Ctrl+C**.
3. For a key-free interface check, run **`start-mock.bat`**. Open **http://localhost:8787**, select **Aditi**, then click the **Cly orb at the right edge**. The panel starts closed, matching the original site.
4. Mock answers are saved references. To use Gemini, stop the mock process, run **`setup.bat`**, paste your Gemini Developer API key into the hidden prompt and press Enter.
5. Run **`start-charon-test.bat`** and keep its terminal open. Open **http://localhost:8787/test-cly.html** (or the printed address if you configured another port). Click **Check connection** and confirm **Provider: gemini** and **Default voice: Charon**, then choose **Open Charon question test**. This confirms configuration; the actual voice test checks account access.

For a source checkout, or after pulling an upgrade, run these commands before starting:

```bash
npm ci
npm run build
```

The testing ZIP already includes its matching `dist/`. An existing `dist/` folder is not automatically rebuilt by the launchers after a source upgrade. On macOS/Linux, run `bash setup.sh` and `bash start-charon-test.sh`; use `bash start-cly.sh --mock` for mock mode. For your normal configured service instead of the isolated test profile, use `start-cly.bat` or `bash start-cly.sh`.

No Python, Ollama, Whisper or separate TTS installation is needed. Real Gemini calls require internet access, model access and quota. Setup saves the key locally but does not test it.

## If voice shows access denied

Use [docs/VOICE_DIAGNOSTICS.md](docs/VOICE_DIAGNOSTICS.md). Earlier Cly versions also used that message for a generic session rejection, so it does not establish that Charon or your key caused the problem. From this folder, `npm run check:voice -- --connect --compare-voices` compares two setup-only Live connections without sending audio or learner records. Share the safe output, not your `.env` or key. Preserve your older working `.env` locally when testing a new extracted folder.

## First useful test

To test account memory, open Cly as **Aditi**, choose **Personalise** in its footer, save **Example first**, **Hindi / Hinglish**, **Slower pace**, and **Soft** with voice following the style. Ask a real Gemini doubt. End voice, sign out and back into Aditi: the choices should remain. Switch to **Rohan**: Aditi's preferences and method ratings must not appear. Below a completed question answer, expand **Explanation feedback** to rate the presentation separately from ordinary thumbs or an understanding mark. Set the saved approach to **Adapt from my feedback** to test automatic recommendations. Mock replies remain fixed references, so they test storage and controls, not adapted teaching quality.

Open **http://localhost:8787/test-cly.html** with the service running.

Expand **Preview the website-style Cly panel at desktop and mobile sizes**. Select **After login · Dashboard** or **Question · Practice**. The **Preview size** selector offers Desktop **1440 × 800**, Laptop **1366 × 900**, Phone **390 × 844** and Small phone **320 × 740**. Choose a profile inside the frame and click the orb. This is the same working tutor and saved demo data at different viewport sizes; the surrounding page is the local test host. Start in mock mode to check layout and controls without an API key.

The default `/` page is now Dashboard. First open **Practice**, discuss one question, then return to **Dashboard** and open **Need help?**. Check the saved activity and last doubt, choose **Continue last doubt**, and confirm that Cly restores the right question conversation. Use **Back to progress** to return. A fresh profile should have an honest empty state. No microphone or spoken reply should start merely because you opened the panel. The demo has no whole-site learning feed, so its overview is labelled as activity saved in Cly.

The panel is clean by default. To expose progress marking, teaching style, language/voice selectors and a separate Send button, select **Show testing controls** outside Cly. You can also open **http://localhost:8787/?controls=test**. Select **Teaching style → Soft** to choose **Achernar**, then start voice. End voice before changing style; the next session uses the selection. The older `/?preview=site` link keeps the clean panel. Typed messages still send with Enter when the Send button is hidden. See [VOICE_AND_BEHAVIOUR.md](docs/VOICE_AND_BEHAVIOUR.md) for the conduct and naturalness assessment.

For the new paper, open **http://localhost:8787/?bank=cat2025-slot1-full**, choose Aditi or Rohan, and select a section/question. Start with **QA Q47** (99 students), **DILR Q25** (B, 70%) or **VARC Q10** (D), then click the Cly orb. The full passage or set data is included automatically. Use **Open uploaded PDF** to compare the original source. VARC Q6, Q14 and Q16 are flagged for source review; do not use them as single-answer grading benchmarks.

The paper is loaded as teaching context and reference solutions. It has not retrained Gemini. To test the older set, choose **Original 15-question trial** and follow these checks:

- Open question 1, **Linear equations**, and click the Cly orb. Ask for a compact full solution; the reference answer is **18**.
- Ask **“Why can b minus c be treated as one variable?”** Check that the explanation addresses that doubt.
- Ask for the equation in symbolic form. Fractions, powers and multiline calculations should appear as mathematics in the same conversation.
- Mark a reply helpful or not helpful, toggle the choice off, and set it again. Choose **Try again** on the latest eligible completed text reply. A successful retry should replace that reply, clear its feedback and leave the learner-message/doubt count unchanged.
- Choose **New chat**, then **Past chats**. Restore the previous conversation for this question and continue it. Open **Usage** to check saved conversation/message counts; these are recorded activity, not API tokens, charges or remaining quota.
- In Gemini mode, click **Talk to Cly** and ask it to show the equation while explaining it. Voice can use `show_math` to display a symbolic card instead of leaving the equation only in spoken words.
- Interrupt with **“Stop, explain the previous step.”** Check that the old audio stops. **End voice** should close the microphone.
- Reopen the conversation and check the saved explanation/equation cards.
- Enable **Show testing controls**, mark a question understood, switch from Aditi to Rohan and check profile separation. Ask **“How am I doing?”** for recorded progress. Reply feedback is separate from an understanding mark.

Check the empty panel, a conversation and the header/composer at all four preview sizes, especially 320 px. The site wrapper preserves the clean default interface and uses the host's hint/explanation permissions for its starter prompts. Voice sessions last 180 seconds by default and can be restarted.

Use **Download test notes** on the test page to save your assessment. Passing software tests does not establish real model accuracy, pronunciation or teaching quality.

## Run the separate acceptance file

With the server running, use a second terminal:

```bash
node test-cly.mjs
```

This writes activity only to the two demo profiles. In real Gemini mode, add `--live-text` only when you want one quota-using text request:

```bash
node test-cly.mjs --live-text
```

For implementation checks, use `npm test`, `npm run build`, and `npm run typecheck:integration`. The integration check uses host-contract fixtures because the complete website is not present here.

## Connect the real website

Follow **[integration/README.md](integration/README.md)**. The wrapper can keep the original `useClyCompanion` handle, question context, selected-text handoff and dashboard panel state.

For the page after student login, install **`ClyDashboardMount`** and its authenticated dashboard bridge. Bind **`site-dashboard-source.ts`** to the website's actual progress loader to include overall learning progress. It is deliberately unconfigured in this partial export; the fallback is explicitly tutor-only. See **[DASHBOARD_INTEGRATION.md](docs/DASHBOARD_INTEGRATION.md)** for installation, scope, resumption and account lifecycle.

The supplied adapter directly reads authored QA hints/solutions and available CAT QA option explanations from the website's existing server interfaces. A separate notes/CMS implementation was absent from the export. Bind **`integration/nextjs/site-note-source.ts`** to the real authenticated notes loader; set **`CLY_REQUIRE_SITE_NOTES=true` on the Next.js host** to require that connection.

This repository has not been deployed to Clymber by these changes. The complete host still needs its own build, access tests and signed-in voice test. The default Past chats/Usage controls use the tutor service's saved records for the current learner and question. Host slots can replace them with existing Clymber controls; old history and billing records are not automatically migrated.

The dedicated Charon test stores chats, transcripts, equations, reply feedback and progress in **`runtime/charon-test.sqlite`**. Normal startup uses `CLY_DB_PATH`, defaulting to **`runtime/cly.sqlite`**. The two histories are separate. Keep these files and `.env` private. Version 1.4.0 adds separate dashboard records automatically, preserving older question data; older installs also receive the previous equation/feedback/retry additions when needed. Stop the service and back up persistent data before upgrading. See **[UPGRADE_NOTES.md](UPGRADE_NOTES.md)** and **[TEST_REPORT.md](TEST_REPORT.md)** for the change details and verification limits.
