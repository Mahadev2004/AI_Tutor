# Diagnose a Gemini voice connection

## What the screenshot establishes

In Cly 1.4.1 and earlier, the message **“Gemini voice access was denied”** could mean an HTTP 401/403, a provider error, or a generic WebSocket close code 1008. That last code does not identify an API-key problem by itself. The old classifier also lost some structured errors when a provider error frame arrived immediately before the connection closed.

Version 1.4.2 corrects those diagnostics. It preserves useful provider status codes, distinguishes a general session rejection from an explicit access denial, and never forwards raw provider messages or key-bearing URLs to the browser. This fixes our error reporting; the cause of an individual user's failed connection remains unconfirmed until their local diagnostic runs.

Charon, the Gemini provider, the default text/Live models and the Live endpoint did not change between the original Node package and 1.4.1. The dedicated Charon launcher selects real Gemini even if a regular local setup was configured for mock mode. A fresh ZIP also does not automatically copy custom settings from an older private `.env`.

## First compare the working setup

Stop other Cly server windows. Start the older folder, open `/test-cly.html`, click **Check connection**, and check whether a spoken conversation still works now. Then repeat with the current folder. Compare provider, text model, voice model, selected default voice and key-configured status. The health page does not expose the key.

If moving to a fresh testing folder, copy your own working `.env` into it locally to preserve model choices, then use the Charon launcher. Do not share that file. Explicit process environment variables take precedence over `.env`; restart the terminal/server after changing a configuration that was inherited from Windows or the shell.

## Run the connection check

From the extracted folder, install dependencies with `npm ci` if the launcher has not already done so. The tutor server does not need to be running for this check.

```bash
npm run check:voice
```

Without flags, this prints safe configuration and instructions only. It makes no network request.

To open one real Live session using the same Gemini model and Charon setup as the test launcher:

```bash
npm run check:voice -- --connect
```

To compare Charon and Puck using the **same key, model and session settings**:

```bash
npm run check:voice -- --connect --compare-voices
```

The comparison opens at most two sequential connections. Each sends only a synthetic setup instruction and closes as soon as Gemini acknowledges it. It sends no learner question, audio, conversation history or profile records. These are real Live connections and may count toward the project's session/rate limits. They do not establish microphone quality, actual speech generation or teaching quality.

The report includes only safe configuration, connection stage, available numeric/canonical status and an authored error category. It does not print the key, full connection URL, raw provider response or provider close reason. You can share the complete diagnostic output.

## Interpret the result

| Evidence | Meaning / useful next action |
| --- | --- |
| Both voices reach setup readiness | That key/model accepted both setups at the time of the check. Try a fresh Cly conversation and microphone session; a handshake alone does not verify the rest of the voice flow. |
| Charon fails while Puck reaches readiness | A voice-specific or transient difference is plausible. Keep the reported codes; do not conclude that all Gemini access is broken. You can temporarily select Puck in Show testing controls and test actual speech. |
| Both fail with explicit 401/403 or an authentication/permission status | Inspect the key restrictions and actual project/model access. A new key in the same project may have the same restriction. |
| Model/setup rejection | Compare the model and supported setup with the earlier working configuration. Do not assume that buying credits or changing the voice resolves a rejected model/session. |
| Rate/quota rejection | Check the Gemini project's current limits; changing the voice does not independently reset project quota. |
| Bare session rejection / close 1008 | The cause is still unspecified. It must not be labelled as a confirmed key or Charon failure. |
| Timeout / connection failure | Check connectivity and the reported stage, then retry once. Do not repeatedly create sessions when a specific permission or configuration rejection is already known. |

`npm run check:api` checks model metadata only. It can succeed while actual Live setup fails, and it tests the text model first. Use the Live check for a voice-connection failure.

## References

- [RFC 6455, section 7.4.1](https://www.rfc-editor.org/rfc/rfc6455#section-7.4.1): 1008 is a generic policy-violation close code.
- [Google Live voice configuration](https://aistudio.google.com/docs/live-api/capabilities#change-voice-and-language).
- [Google API error guide](https://aistudio.google.com/docs/api-errors).

Changing the diagnostics does not change the tutor's models, Charon voice default, microphone behavior, signed website permissions or saved learner records.
