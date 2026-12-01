# Cly tutor · voice pilot

This package runs Cly as a local website so you can test its explanations, live voice and saved learner progress before connecting it to your main site. Start with the same 15 CAT Quantitative Ability questions from the earlier tutor package.

**Start with [START_HERE.md](START_HERE.md) for the Windows steps.**

## Run from this repository

This repository contains the source of the tested Cly tutor package. Generated `dist/` files are built locally; the launch scripts build them automatically if they are missing. The original ZIP includes a prebuilt interface.

```bash
npm ci
npm run build
npm run start:mock
```

For real Gemini voice, run the setup script and use `npm start` instead. See `START_HERE.md` for the Windows launchers and `integration/README.md` for website integration.

## What is included

- Cly's panel, launcher, orb and visual identity, adapted from your supplied website export.
- Concise explanations and related follow-up doubts, with English, Hindi and Hinglish support.
- Gemini Live microphone input, speech recognition, input/output transcripts and spoken replies. You can interrupt a reply, end voice, or choose a supported voice.
- Separate saved profiles in the local test app, explicit “understood” / “needs review” choices and an on-demand progress summary.
- A signed website integration bridge that connects the tutor to your existing authenticated user and current question.
- A browser test checklist and a separate command-line acceptance file.

The response rules answer the latest doubt first, use one method, stay on the current question and expand when asked. A hint remains a hint; a full explanation is available when the question's server-authorized access permits it.

Mark-LVII was studied as a behavioral reference for the voice interaction. This package contains no Mark desktop controls, browser automation, shell actions, wake-word listener, general agent tools, Mark model weights or copied Mark source. Gemini supplies the model; this is a smaller tutor application around that model.

## Runtime and models

| Task | Default |
| --- | --- |
| Written explanations | Gemini Developer API · `gemini-3.5-flash-lite` |
| Speech recognition, transcripts and spoken replies | Gemini Live API · `gemini-3.8-live` |
| Default voice | `Charon` |
| Local server | Node.js 24+; Node.js 24 recommended |
| Saved chats and progress | SQLite · `runtime/cly.sqlite` |
| Local address | `http://localhost:8787` |

The live-audio path does not need separate Whisper, Coqui, Python or Ollama installations. Normal Gemini operation requires internet access and a Gemini Developer API key with access to the configured models. Claude credits do not pay for these Gemini calls.

Your uploaded Cly export used Vertex AI and the full Clymber app's dependencies. This standalone package uses the Gemini Developer API so it can run with a Google AI Studio key. Your key stays in the Node server; it is not entered in the web page or shipped to the browser. Text, question context and live microphone audio are sent to Google when you use real Gemini mode.

## Run on Windows

1. Install [Node.js 24](https://nodejs.org/), including npm. Reopen the terminal after installing it.
2. Extract the complete ZIP into a new folder. Keep all files together. Stop any previous Cly server with **Ctrl+C** before starting this one.
3. For an API-free interface check, double-click **`start-mock.bat`**. Its replies are clearly labelled saved reference examples. It does not provide real voice or measure the AI's explanation quality.
4. For real Gemini, close the mock server, double-click **`setup.bat`**, and paste your Gemini key into the hidden terminal prompt. No characters appear while you type or paste; press Enter when finished.
5. Double-click **`start-cly.bat`**. The first launch installs the pinned npm dependencies and builds the UI if needed. Keep its terminal open.
6. Open **http://localhost:8787**. Choose **Aditi** or **Rohan**, then use the Cly panel beside a question.

Setup stores the key in `.env`; it does not make an API request or prove model access. On a fresh package the selected provider is Gemini. If you edited `CLY_PROVIDER` yourself, set it back to `gemini` for real testing. `start-mock.bat` overrides the provider only for that launch.

On macOS or Linux, run `bash setup.sh` and `bash start-cly.sh`. For the explicit mock demo, run `bash start-cly.sh --mock`.

## Test before integrating

Open **http://localhost:8787/test-cly.html** while the server is running. Use **Check connection**, **Check microphone permission**, then **Open Cly tutor**. A microphone-permission check opens and immediately closes the microphone; it makes no model request.

Start with question 1, **Linear equations**:

1. Ask: **“Give a compact full solution.”** The reference answer is **18**.
2. Ask: **“Why can b minus c be treated as one variable?”** Check that Cly answers this doubt directly instead of restarting the whole solution.
3. In Gemini mode, choose a voice and click **Talk to Cly**. Ask the same doubt in your preferred language.
4. While it speaks, say **“Stop, explain the previous step.”** Check that the old audio stops and the correction is addressed. **End voice** should release the microphone.
5. Mark the question understood in Aditi, switch to Rohan, and confirm that Aditi's chat and status are not shown as Rohan's.
6. Click **My progress** or ask **“How am I doing?”** Check that the summary matches recorded activity. Try the request by voice as well.
7. Stop and restart the server. The same profile's saved history and understanding choices should remain.

Use the checklist's **Download test notes** button to save your own assessment. Software tests cannot decide whether the voice explanation is satisfactory to you.

### Separate acceptance file

With the local server running, open a second terminal in the extracted folder:

```bash
node test-cly.mjs
```

This creates test conversations and progress records for Aditi and Rohan. In mock mode it checks the saved-reference reply flow. In Gemini mode it skips paid generation by default. To request one real text explanation explicitly:

```bash
node test-cly.mjs --live-text
```

That request uses your Gemini quota. It still does not test a real microphone or grade the teaching quality.

Additional checks:

```bash
npm test
npm run build
npm run check:api
```

`check:api` checks model metadata access only. A successful result does not establish available quota, actual generation or a successful Live voice connection. See `TEST_REPORT.md` for the checks performed on this package and their limits.

## Profiles and progress

Aditi and Rohan are isolated local test profiles, not real Clymber accounts. Switching them is useful for checking ownership boundaries. The site integration replaces demo selection with your verified website login.

The summary covers questions and conversations recorded by this package. “Understood” is an explicit learner self-report, not a test score, automatic mastery judgment or imported exam result. Asking for a summary does not count as another learning doubt. Starting a new chat keeps previously recorded progress.

The database persists in `runtime/cly.sqlite`; keep the runtime directory if you want to retain this pilot's chats. It contains student text/transcripts and progress, not raw microphone recordings or your Gemini key. Do not publish it with your website source or share it with a deployment ZIP. The integration guide describes account erasure and persistent storage.

Voice sessions last up to **180 seconds** by default. At the limit, start voice again; Cly loads bounded saved context. It does not silently reconnect or switch providers. Changing question, switching profile or ending voice stops the old microphone session.

## Connect it to your site

Read **[integration/README.md](integration/README.md)** after the local tests are satisfactory. It includes the Next.js profile/question bridge and a component mount example.

The production mode requires a real Gemini key, HTTPS and a separate shared signing secret. The host resolves the learner through its existing `getCurrentUser()` function and loads authoritative question context. The service never accepts a browser-selected user ID as authentication. Site sessions last **15 minutes** and are scoped to the question IDs authorized by the latest bridge exchange. Reopen Cly from the signed-in question page to renew that access.

The supplied website ZIP was a partial export. Your complete app's authentication, database, question banks and theme are still required to integrate and test the bridge. The new component's props differ from the original export, so use the documented mount rather than blindly overwriting existing host components. The sample host adapter covers QA and submitted CAT QA review questions; broader content needs its own reviewed adapter.

## Common setup problems

| Symptom | What to check |
| --- | --- |
| Node is not found | Install Node.js 24 and reopen the terminal. |
| Port 8787 is already in use | Stop the old Cly terminal with Ctrl+C, then launch again. |
| Key configured, but access denied | Confirm a Gemini Developer API key and access to the chosen model. Check that key's API restrictions, project and region. A Vertex credential or Claude key will not work here. |
| Quota or rate-limit error | Check the Gemini project's quota/billing and retry later. |
| Voice is unavailable in mock mode | Close the mock server and launch `start-cly.bat` with Gemini configured. |
| Browser cannot use the microphone | Open the localhost URL, allow microphone permission, and select a working input device. Outside localhost, use HTTPS. |
| A downloaded test HTML file cannot connect | Use `http://localhost:8787/test-cly.html`; do not run account checks from a `file://` page. |
| Site session expired or question access changed | Reopen the tutor through the site's authenticated question page. |

There is no automatic switch to mock answers after a real API failure. Real key access, live inference, microphone quality, pronunciation and latency must be checked on your machine; they were not verified with your credentials during package creation.
