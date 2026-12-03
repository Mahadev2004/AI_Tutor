# Cly 1.10.0 — integrated visual extension

Adds assignment tables with selected cells, linear and clockwise arrangements, ratio/mixture bars and equation fragment highlighting to the existing 1.9.3 visual system. Text and voice reuse the current fenced visual protocol and show_visual function; no additional generation request, model, credential or rendering dependency is introduced. Visual elements in the four new renderers can populate a follow-up doubt in the composer; the learner chooses whether to send it. Geometry focus and existing rendering are retained. Hint-mode diagrams are conservatively restricted to source highlights; this does not guarantee semantic correctness of every highlight or note.

Token telemetry uses provider-reported usage counts when available, with no learner content or credentials. Text also records normalized visual JSON character count (not an exact token count). Live usage events may be cumulative; do not sum them without checking provider semantics. A 10% cost increase is a measurement target, not a guaranteed result. Dynamic diagrams are shape-validated, not independently mathematically verified.

## Test
Run npm ci, npm test, npm run build, npm run test:browser. Test text and voice for each type, inspect a saved reply after reload, click a cell or term and send the drafted follow-up, verify hints, interruptions, mobile layouts, and compare token counts against 1.9.3 using matched questions. The existing Cloudflare deployment requires a new frontend and Worker build; do not patch its backend alone.

No billing changes. No deployment is implied by this commit.
