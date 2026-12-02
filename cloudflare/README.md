# Cly on Cloudflare

Live review site: https://cly.clymber-lab.workers.dev (Worker `cly`, now version 1.6.3)

## Fix: "Google rejected the request" and "Cly couldn't start voice"

### What was wrong

Each review session runs in its own `ClyReviewer` Durable Object, and **every Gemini call
(text answers and the Live voice WebSocket) is made from inside that Durable Object**.

A Durable Object stays in the Cloudflare data center where it was first created. Cloudflare
doesn't host Durable Objects in India, so sessions started from India were often created in
**Hong Kong (HKG)**. The Gemini Developer API doesn't serve requests from Hong Kong:

| Path  | What Google did                                   | What Cly showed                                   |
|-------|---------------------------------------------------|---------------------------------------------------|
| Text  | HTTP 400 `FAILED_PRECONDITION` (unsupported location) | "Google rejected the request. Check the configured model and Gemini Developer API key…" |
| Voice | WebSocket closed with code 1007 during setup      | "Cly couldn't start voice." (`LIVE_CONFIG_REJECTED` in logs) |

The model names and the API key were fine. Sessions whose Durable Object happened to be
created in a supported location worked normally. The Worker hid the cause because it threw
away Google's error body.

### What changed

1. **New Worker `cly-gemini-egress`** ([gemini-egress/](gemini-egress/)) uses an explicit
   placement hint (`gcp:asia-south1`, Mumbai), so it always runs in a Gemini-supported
   region. It only forwards requests to `generativelanguage.googleapis.com`. It has no
   public URL; only the `cly` Worker reaches it, through the `GEMINI_EGRESS` service binding.
2. **`cly` Worker 1.6.3** sends all Gemini traffic through `env.GEMINI_EGRESS` instead of
   global `fetch`. This covers the text `generateContent` call and the Live WebSocket
   upgrade. Existing Hong Kong sessions now work without losing their saved data.
3. **Real error reasons are logged** (with the API key redacted):
   - `cly_gemini_text_error`: Google's HTTP status, error status and message for text failures.
   - `cly_live_upstream_close`: Google's close code and reason for voice failures.
   - `cly_gemini_egress`: shows where the relay ran (`placement`).

   An unsupported region now shows a clear `GEMINI_REGION` message, and an invalid key
   returning 400 shows `GEMINI_AUTH`.
4. **Repository source** ([server/gemini-errors.mjs](../server/gemini-errors.mjs)) adds an
   `unsupported_location` category on top of the diagnostics from PR #1. Text failures map
   to `GEMINI_REGION`; voice failures are logged with the same category. As that module
   requires, only the category is logged, never Google's message.

   Note: the patched 1.6.3 bundle that's live on Cloudflare also logs Google's message text
   (with the key removed). When you rebuild the Worker from this repository, it switches to
   category-only logging.

### Change needed in the Worker entry source

The Worker entry file (exports `ClyReviewer` and the default fetch handler) isn't in this
repository yet. The live 1.6.3 bundle was patched directly. When you add or rebuild that
entry file, keep these three changes, or the bug will come back:

```js
// In ClyReviewer's constructor
this.egress = env.GEMINI_EGRESS ?? null

// Text provider: route generateContent through the egress Worker
textProvider: (config, args) => generateText(config, args, {
  fetchImpl: (url, init) => this.egress
    ? this.egress.fetch(new Request(url, { ...init, redirect: 'manual' }))
    : fetch(url, { ...init, redirect: 'manual' }),
}),

// Live voice: open the upstream WebSocket through the egress Worker
// (inside the upstreamFactory that converts wss:// to https:// with Upgrade: websocket)
const init = { headers: { Upgrade: 'websocket' }, signal, redirect: 'manual' }
const response = await (this.egress ? this.egress.fetch(new Request(httpsUrl, init)) : fetch(httpsUrl, init))
```

### Deploy

```bash
# 1. Relay (deploy first; the cly Worker binds to it)
cd cloudflare/gemini-egress && npx wrangler deploy
# 2. Main Worker (from its build folder, with wrangler.jsonc from cloudflare/cly-worker)
npx wrangler deploy
```

### Checking it

In the Cloudflare dashboard, open **Workers & Pages → cly → Logs** and search for
`cly_gemini_text_error` or `cly_live_upstream_close`. Then open **cly-gemini-egress → Logs**
and check that `placement` reads `remote-BOM` (or another supported location), not `HKG`.

## Voice stops when the learner leaves the tab (Cly 1.6.6)

Before 1.6.6, a voice session kept listening and answering after the learner switched tabs,
because it only ended on Stop or after 3 minutes.

- **Source fix:** [src/audio/voice-session.ts](../src/audio/voice-session.ts) ends the session when
  the page is hidden (tab switched, window minimised or screen locked). It uses the normal Stop
  path, so the microphone closes and the transcript is saved. Tests:
  [tests/voice-tab-hidden.test.mjs](../tests/voice-tab-hidden.test.mjs).
- **Live site until the frontend is rebuilt:** the deployed `cly` Worker also injects a small
  `/cly-tab-guard.js` script into each page. When the page is hidden it sends `stop` on the voice
  WebSocket. Once you rebuild and deploy the frontend with the source fix, the Worker script is no
  longer needed, but keeping it is harmless.
