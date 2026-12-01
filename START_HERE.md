# Start here · Cly voice tutor

This is a standalone test package for Cly's panel, the existing 15 CAT QA questions, Gemini voice and per-learner progress. Use the local version first; connect it to your main website after you are satisfied with its explanations.

## Windows: first run

1. Install **Node.js 24** from **https://nodejs.org/**. Include npm, then reopen the terminal.
2. Extract the entire ZIP into a new folder. Stop any old Cly server with **Ctrl+C**.
3. To check the interface without an API key, double-click **`start-mock.bat`**. It installs dependencies/builds if needed. Open **http://localhost:8787** and choose **Aditi**. Mock answers are fixed references and voice is unavailable.
4. To try the real model, stop the mock server, run **`setup.bat`**, paste your **Gemini Developer API key** into the hidden prompt and press Enter. The key is saved locally; this setup step does not call Gemini.
5. Run **`start-cly.bat`** and leave the terminal open. Open **http://localhost:8787** again. The page should say **Gemini mode**.

No Python, Ollama, Whisper or separate TTS installation is needed. Real Gemini needs internet access and appropriate model access/quota. The default models are `gemini-3.5-flash-lite` for text and `gemini-3.8-live` for speech recognition, transcripts and spoken replies.

## First useful test

Open **http://localhost:8787/test-cly.html** and keep the tutor in another tab.

- Select question 1, **Linear equations**. Ask for a compact full solution. Its reference answer is **18**.
- Ask **“Why can b minus c be treated as one variable?”** The reply should address that exact doubt.
- In Gemini mode, choose a voice and press **Talk to Cly**. Ask the same question in English, Hindi or Hinglish. Check whether the transcript and explanation match what you said.
- Interrupt with **“Stop, explain the previous step.”** Check that old audio stops. Press **End voice** and confirm the microphone closes.
- Mark question 1 understood in Aditi, then switch to Rohan. Their chats and progress should remain separate.
- Click **My progress** or ask **“How am I doing?”** The summary should describe saved activity and self-reported understanding.
- Restart the server and return to Aditi. The saved chat and progress should still be there.

Mark each item on the test page and choose **Download test notes**. Voice sessions end after **180 seconds** by default; start voice again to continue with saved context.

## Run the separate test file

Keep the server running and open another terminal in the extracted folder:

```bash
node test-cly.mjs
```

It writes only the two local demo profiles. In Gemini mode it does not make a paid text request unless you run:

```bash
node test-cly.mjs --live-text
```

That option requests one real explanation and uses your Gemini quota. Microphone/voice quality still needs the manual check above.

## After local testing

Read **`integration/README.md`** to connect the tutor to your website's verified user and current question. Demo names are not real site logins. Site sessions are scoped and expire after 15 minutes; reopen the tutor from the signed-in question page to renew them.

Chats and progress are saved in **`runtime/cly.sqlite`**. “Understood” is a learner choice, not an exam result or proof of mastery. Keep your `.env` key and runtime database private.

See **`README.md`** for configuration/troubleshooting and **`TEST_REPORT.md`** for software verification. A passing build or test suite does not prove that your key can generate speech or that the explanations meet your standard. Those checks need your live session.
