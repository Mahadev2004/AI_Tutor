# Gemini access and session reliability investigation

The public Cloudflare review deployment reported LIVE_CONFIG_REJECTED, WebSocket 1007 during setup, with zero input audio frames. Successful sessions used the same configured model. A separate typed request was rejected. These observations do not establish that the account tier is the root cause.

This source change preserves separate text and voice paths, adds bounded parsing of provider errors, records only allowlisted error categories/status/field names, and distinguishes explicit billing/tier restrictions, invalid keys, model access, quota, and request/precondition errors. Unknown 1007/400 responses remain ambiguous. Never log raw Google messages, keys, URLs, question text, learner profiles, or audio. It does not change the model, tier, credentials, or automatically spend additional quota.

## Operator checks
- `npm run check:api`: metadata only, no generation.
- `npm run check:api -- --generate`: opt-in minimal and structured synthetic text generation. These two requests consume project quota and contain no learner data.
- `npm run check:voice`: existing setup-only voice diagnostic.
- In AI Studio inspect the project linked to the configured key, its Billing and Rate Limits pages, and the configured models' availability. Never copy the API key into an issue or repository.
- For HTTP 400 or 403 and WebSocket 1007, do not blindly retry or switch to a paid model. Distinguish explicit error facts from generic rejection.
- Run `node --test tests/gemini-errors.test.mjs` and the full project's tests/build on the supported Node version before release.

Cloudflare 1.6.2's deployment-specific adapters and ticket persistence were previously packaged separately; this change is based on repository 1.6.0. Integrate the provider change with the deployed source package (server/live-core.mjs on Cloudflare), then run deployment acceptance tests before updating the public version. No production deployment is implied by this commit.
