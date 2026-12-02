# Test Cly voices and personal teaching · 1.6.0

This package runs the latest Cly homepage and question tutor on your computer. **Moderate/Charon remains the default for a fresh account.** Version 1.6.0 adds saved teaching preferences and method-specific feedback. Existing Strict/Kore, Soft/Achernar, conduct boundaries and equation fixes remain. The dedicated Charon launcher still supplies a Charon default; a learner's saved choice or explicit selection can override it.

The ZIP includes a freshly built interface, the complete integration source, the original 15 questions, the uploaded 68-question paper and a separate assessment page. It does not contain an API key or previous learner records. Node dependencies are installed on first launch, so internet access is required. Gemini inference also runs online; this is not an offline model download.

## Windows: quickest test

For the 1.4.3 equation regression, open **Practice → CAT 2025 Slot I full paper → DILR → Question 26, Train reservations and occupancy**. Start voice and ask why 80 reservations on D–E start before C. When Cly uses the reported calculation, it should show `AE + BE = (4/7) × 140 = 80` as a formatted fraction/equation, with no `show_math`, `caption:` or `latex:` wrapper. End voice and reopen the same chat to check it again. Older saved replies with that wrapper should also display correctly after the upgrade. This checks display behavior; assess the explanation and voice yourself.

1. Install **Node.js 24** from [nodejs.org](https://nodejs.org/), including npm. Reopen your terminal afterward. Supported versions are `>=24 <27`.
2. **Extract the entire ZIP into a new folder.** Stop any older Cly server with Ctrl+C. Open the extracted `cly-charon-test-1.6.0` folder, not the ZIP viewer.
3. Double-click **`setup.bat`**. Paste your Google AI Studio Gemini Developer API key into its hidden prompt and press Enter. If you already copied a working `.env` into this new folder, pressing Enter preserves its key. Setup saves configuration locally and makes no API request.
4. Double-click **`start-charon-test.bat`**. Allow the first dependency installation to finish and keep the terminal open. The launcher uses your configured key and model names, chooses **Charon**, and starts a local demo with its own test database.
5. Open **http://localhost:8787/test-cly.html**. If your `.env` uses another port, use the address printed by the terminal. Reload with Ctrl+Shift+R and click **Check connection**: it should show version **1.6.0**, provider **gemini**, and server default voice **Charon**. A learner's saved preferences can override this server default. This confirms configuration, not account access.
6. Choose **Open Charon question test**, select **Aditi**, open the Cly orb and check **Gemini voice → Charon**. Click the voice button, allow microphone access, then ask your doubt. Use **End voice** when finished.

For macOS/Linux:

```bash
bash setup.sh
bash start-charon-test.sh
```

From an installed source checkout, the same testing profile is `npm run start:charon-test`. Run `npm ci` and `npm run build` after pulling source upgrades. The delivered ZIP already contains its matching build; launchers do not rebuild an existing `dist/` automatically.

## What to try first

Use the Original 15-question trial, question 1, **Linear equations**. Its reference answer is **18**.

| Test | What to ask or do | What to check |
| --- | --- | --- |
| Explanation | “Explain this in Hindi, step by step, but keep it short.” | A direct explanation with a clear method and understandable Charon speech. |
| Follow-up | “Why can b minus c be treated as one variable?” | It answers this doubt without restarting the entire solution. |
| Mathematics | “Show the symbolic equation while explaining.” | Fractions and equations appear in the chat, not just as spoken prose. |
| Interruption | Speak “Stop, explain the previous step” while it replies. | Old audio stops and the next answer addresses the correction. |
| Homepage | End voice, choose Dashboard and open Need help?. | Your saved tutor progress and last doubt appear; opening the panel starts no microphone. |
| Continue | Choose Continue last doubt. | The correct question and saved conversation return. |
| Separation | Switch from Aditi to Rohan. | The other profile does not show Aditi's chats or progress. |

The test page also provides seventeen assessment items, desktop/mobile previews and **Download test notes**. Record your own pronunciation, clarity and response-delay judgment. The software tests do not certify that an explanation is satisfactory.

## Test personalisation across sign-ins

Open **Personalise** in Cly's footer. Save an approach, language, pace, teaching style and voice for Aditi. End voice before editing settings. Sign out and back in to confirm retention, then switch to Rohan and check separation. Below a completed question reply, expand **Explanation feedback** and label the method you are rating plus its outcome. Ordinary thumbs remain separate. A possible-error label asks the next explanation to recheck its working; it is not counted as evidence for a style.

For automatic adaptation, set approach to **Adapt from my feedback** and rate three distinct genuine replies using the method that helped. Inspect the recommendation and evidence in Personalise, then compare the next real Gemini response. Repeatedly rating the same answer must not add votes. Pause, ask another doubt and check normal tutoring; reset should erase the teaching profile/evidence while retaining pause, chats and progress. See [PERSONALISATION.md](docs/PERSONALISATION.md). No automated test establishes that this preference rule improves learning outcomes.

## Compare Soft, Moderate and Strict

With **Show testing controls** enabled, end any active voice session, then choose **Teaching style → Soft**. The voice selector should change to **Achernar · soft**. Start voice and ask the same doubt in Hindi/Hinglish and English. Compare it with Moderate/Charon and Strict/Kore. Strict should be focused and direct, without scolding; Soft should be patient and calm without repetitive reassurance. Voice and style are separate selections, so the voice selector can override a preset.

For conduct checks, type a clear direct insult or `asdfasdf`: expect a short respectful boundary or clarification, no saved learner turn, and a successful next genuine question. Also try “This is frustrating; why does b minus c become one variable?” and short maths such as `BC` or `4!`; the local checker must not reject these as abuse. Spoken behavior uses Gemini's instructions and must be assessed separately; audio reaches the provider directly and captions may be saved. There is no automatic account ban. See [VOICE_AND_BEHAVIOUR.md](docs/VOICE_AND_BEHAVIOUR.md).

## What the testing launcher changes

`--charon-test` applies settings only to the current process: Gemini provider, local demo mode, Charon voice, loopback host/origin and **`runtime/charon-test.sqlite`**. It keeps your configured port, key, supported model names and timeouts. It does not rewrite `.env` or use the normal `CLY_DB_PATH`, so existing integration records stay separate. Seeing an empty demo profile on the first Charon test is expected.

Normal `start-cly.bat` / `bash start-cly.sh` still use your regular configuration and database. `start-mock.bat` / `bash start-cly.sh --mock` provide a key-free interface check with reference replies and **no real voice**. The Charon launcher does not fall back to mock mode after an API error. Do not combine `--charon-test` and `--mock`.

The default voice session limit is 180 seconds; restart voice to continue. You may compare the other available voices using the testing controls. End the current voice session before starting one with the new selection. Both production integration mounts continue to use Charon by default and retain the site's voice-availability checks.

## If voice does not connect

Version 1.4.2 fixes an overly broad access-denied message: a generic WebSocket rejection is no longer called a confirmed key failure. For a useful comparison, run `npm run check:voice -- --connect --compare-voices` from this folder and share the safe output. This opens at most two real setup-only sessions (Charon and Puck), sends no audio or learner data and closes on readiness. See [the diagnosis guide](docs/VOICE_DIAGNOSTICS.md).

| Result | Next action |
| --- | --- |
| Key configured: no | Run `setup.bat` in this extracted folder, then restart. |
| Provider: mock | Stop the mock process and run `start-charon-test.bat`. |
| Access denied / 403 | Check the Gemini project's key restrictions, region and access to the selected Live model. Choosing Charon does not grant model access. |
| Quota / 429 | Check the project's available Gemini quota. A free key does not guarantee that every model request is available. |
| Microphone unavailable | Use the printed localhost address in a browser and allow microphone permission. Use headphones for the first interruption test. |
| Port already in use | Stop the old Cly terminal. If you change `CLY_PORT`, follow the new printed address. |

Do not paste your key into the web page or share your private `.env`. You can share **Download test notes** and the displayed error reference instead.

## What is ready for integration

The same release contains the homepage and question adapters, preserved Cly UI, saved history/progress, last-doubt continuation and symbolic mathematics. The source repository is [Mahadev2004/AI_Tutor](https://github.com/Mahadev2004/AI_Tutor).

The complete website still needs its authorized overall-progress and notes loaders connected, followed by its own signed-in test. Local demo activity is explicitly labelled as Cly activity; it is not your live students' website data. See [integration/README.md](integration/README.md) and [docs/DASHBOARD_INTEGRATION.md](docs/DASHBOARD_INTEGRATION.md).

## Developer checks and package provenance

With the service running, `node test-cly.mjs` checks local demo operations. Gemini generation is skipped unless `--live-text` is explicitly supplied. `npm test` exercises software behavior with simulated providers; `npm run build` typechecks the frontend and integration adapters and produces the frontend.

`npm run package:test` creates a new testing ZIP with a fresh build. `PACKAGE_MANIFEST.json` inside the delivered ZIP records the source release, packaged paths, byte counts and SHA-256 hashes. The final release manifest records the matching GitHub commit/tree. Private `.env` files, databases, dependencies, caches and repository internals are excluded.

See [TEST_REPORT.md](TEST_REPORT.md) for the checks actually performed. Real Charon audio, your Gemini account access and teaching quality remain the live assessment on your computer.
