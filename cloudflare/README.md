# Cly on Cloudflare (testing site)

Testing site: https://cly.clymber-lab.workers.dev (Worker `cly`).

From Cly 1.7.0 the Worker is built from this repository. Before that, the live Worker was a
separately packaged build whose source was never committed, so repository changes did not reach
the site.

## How it is built

| Part | Source |
| --- | --- |
| Worker entry: review cookie, `ClyReviewer` Durable Object, asset serving | [cly-worker/src/worker.mjs](cly-worker/src/worker.mjs) |
| Durable Object SQLite adapter, voice tickets, Node-style request/response | [cly-worker/src/runtime.mjs](cly-worker/src/runtime.mjs) |
| `ws` replacement over Workers WebSockets (Gemini Live through the relay) | [cly-worker/src/ws-shim.mjs](cly-worker/src/ws-shim.mjs) |
| Tutor API, the same code the Node service runs | [../server/api.mjs](../server/api.mjs) and the other `server/` modules |
| Frontend | `npm run build` (Vite) into `dist/`, served as Worker assets |
| Gemini region relay | [gemini-egress/](gemini-egress/) |

Each browser gets a random `cly_reviewer` cookie and its own `ClyReviewer` Durable Object with its
own SQLite storage. Reviewers start with **Your name** on the test page (`POST /api/cly/review/login`).

## Deploy

Automatic: Cloudflare Workers Builds is connected to this repository. Every push to `main` runs:

| Setting | Value |
| --- | --- |
| Build command | `npm ci && npm run build:worker` |
| Deploy command | `npx wrangler@4 deploy -c cloudflare/cly-worker/wrangler.jsonc` |
| Root directory | `/` |
| Build variable | `NODE_VERSION=24` |

Manual, from the repository root:

```bash
npm ci
npm run build:worker     # Vite build + paper PDF into dist/
npm run deploy:worker    # wrangler deploy with cloudflare/cly-worker/wrangler.jsonc
```

`GEMINI_API_KEY` is a Worker secret and stays across deploys:
`npx wrangler secret put GEMINI_API_KEY -c cloudflare/cly-worker/wrangler.jsonc`.

Deploy the relay before the first `cly` deploy on a new account:
`cd cloudflare/gemini-egress && npx wrangler deploy`.

## Gemini region relay

A Durable Object stays in the Cloudflare location where it was created. Cloudflare has no Durable
Object locations in India, so sessions from India are often created in Hong Kong, which the
Gemini Developer API does not serve (text: HTTP 400 `FAILED_PRECONDITION`; voice: close 1007).
`cly-gemini-egress` runs with a `gcp:asia-south1` placement hint and forwards only
`generativelanguage.googleapis.com` requests. The `cly` Worker sends all Gemini traffic, text and
the Live WebSocket, through its `GEMINI_EGRESS` service binding. Unsupported-region errors show
as `GEMINI_REGION` / `LIVE_REGION_UNAVAILABLE`.

To check it: in **cly-gemini-egress → Logs**, the `cly_gemini_egress` event's `placement` should
be a supported location such as `remote-BOM`, not `HKG`.

## Voice stops when the learner leaves the tab

[src/audio/voice-session.ts](../src/audio/voice-session.ts) ends voice when the page is hidden
(tab switched, window minimised, screen locked). Until 1.7.0 the live site, which could not be
rebuilt from the repository, injected a `/cly-tab-guard.js` script instead. The Worker built
from this repository no longer needs it.

## Tests

`tests/cloudflare-worker.test.mjs` runs the Worker entry in Node with stand-ins for Durable Object
storage, assets and WebSockets: health, review login, questions, the paper PDF, a typed doubt and
a voice upgrade through the relay.
