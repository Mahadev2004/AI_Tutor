# Phase 2 changes

## 1.7.0: the testing site is built from this repository

The Cloudflare Worker behind https://cly.clymber-lab.workers.dev used to be a separately
packaged build. Its source is now in `cloudflare/cly-worker/src/`, running the same tutor API
as the Node service (`server/api.mjs`). Every push to `main` builds and deploys the site through
Cloudflare Workers Builds. See [cloudflare/README.md](../cloudflare/README.md).

## 1.8.0: VARC and DILR teaching, busy-time handling, model comparison

**VARC and DILR.** [server/sections.mjs](../server/sections.mjs) detects the question kind
from the supplied question and adds teaching rules for it:

| Kind | How Cly teaches it |
| --- | --- |
| Reading comprehension | Finds the paragraph, separates stated / implied / not said, and labels why each wrong option fails (not stated, too broad, too extreme, distorted, opposite, irrelevant). |
| Para jumble | Opening sentence, then mandatory pairs from pronouns, connectors, example-after-claim and time order; TITA answer as digits. |
| Odd one out | The common theme of the others, then why the odd sentence breaks it. |
| Sentence placement | What the sentence needs before and after it, checked at each slot. |
| Summary | Main point in one line; rejects too narrow, too broad, new idea or changed stance. |
| DILR set | Clues as a grid or table filled step by step with the clue number for each deduction; named cases; must-be-true versus could-be-true. Text replies show a Markdown table; voice describes the grid row by row. |

Hint mode points to where to look or the first deduction only. VARC never calls `show_math`.
The website adapter (`integration/nextjs/resolve-cly-question.ts`) still accepts only QA practice
and submitted CAT QA review; opening it to VARC/DILR needs the website's own VARC/DILR context
loaders, which are not in this repository.

**Busy times.** When Gemini answers a typed doubt with a rate limit (429) or a temporary failure
(5xx), Cly retries up to twice, after `Retry-After` or a short backoff, and never past the reply
timeout. Billing, key and request errors are not retried. The learner then sees "Cly is getting a
lot of questions right now. Please ask again in a few seconds." An explicit HTTP status from
Google now decides the error category before the message text, which fixes two long-failing
voice error tests.

**Cheaper text model test.** `npm run compare:models` sends the same CAT doubts (2 QA, 2 VARC,
2 DILR by default) to each model and reports key matches, latency, tokens and USD per 1,000
replies into `runtime/model-compare/`. It needs `GEMINI_API_KEY` in `.env` and spends real
quota (questions x models requests). Example:

```bash
npm run compare:models -- --models gemini-3.5-flash-lite,gemini-3.8-flash --per-section 3 --price gemini-3.8-flash=0.50/3.00
```

Key matching is a rough check; read the answers in the report for explanation quality.

## 1.9.0: visual explanations

Cly can now show a simple visual while it explains, in typed replies and during voice. The model
describes the visual as data; [server/visuals.mjs](../server/visuals.mjs) validates it and the
panel draws it ([ClyVisual.tsx](../src/components/ai-companion/ClyVisual.tsx)). Invalid visuals
are dropped, so they never break a reply.

| Visual | Use |
| --- | --- |
| Highlight | Marks the exact words of the question, passage or an option that Cly is talking about. The words must really be in that text. The test page also marks them in the question itself. |
| Steps | The solution as a short flow of boxes and arrows. |
| Number line | Inequalities, ranges and positions. |
| Venn diagram | Two or three overlapping groups with counts. |
| Bar chart | A few quantities side by side. |
| Geometry sketch | Points, segments, circles and labels (a sketch, not to scale). |

Typed replies carry visuals as ```` ```cly-visual ```` blocks inside the answer; voice uses the
`show_visual` tool and the visual is saved in the transcript the same way, so it reappears in
past chats. At most three visuals per reply. Homepage (dashboard) replies have none.

**1.9.1.** Voice no longer stops with "The connection is falling behind" right after connecting.
Microphone audio recorded while voice was still connecting used to be sent in one burst when it
became ready; it is now dropped, and a short upload backlog skips audio instead of ending voice.

**1.9.2.** Cly is told when to draw (a steps flow for full solutions, a sketch for geometry, a
highlight when the point is in the wording) instead of only "when useful". Voice `show_visual` takes
typed fields rather than one JSON string. Fixable mistakes are repaired, not dropped: geometry in any
units is fitted to the sketch, a number line widens to its marks, unknown Venn regions and extra steps
are skipped. Every visual shown or dropped is logged as `cly_visual` (type and reason only) in the
Worker logs. Cly also reads through typos, shorthand and Hinglish spellings instead of asking for a
clearer message.

**1.9.3.** Geometry explanations draw the figure without being asked, then a `focus` step before
each step of the working: the same figure, smaller, with the sides and points that step uses
highlighted (a new line such as an altitude is added dashed). Focus works on a figure from an
earlier reply too; up to six focus steps per reply. Voice is told to speak at roughly 110 to 120
words a minute with a pause after each step; learners who want it slower still can save the slow
pace in Personalise.

## 1.11.0: automatic tone, one voice

Cly keeps one voice for the whole solution and changes only its demeanour, from how long the
learner has been working on the current question ([server/tone.mjs](../server/tone.mjs)):

| Time on the question | Tone |
| --- | --- |
| under 5 minutes | soft: gentle and patient |
| 5 to 15 minutes | moderate: balanced and concise |
| over 15 minutes | strict: focused and direct, never harsh |

Time runs from the learner's first message of the current attempt (text or voice, in any chat of
that question). A break of more than 30 minutes starts a new attempt, so a learner coming back
later starts soft again. Text replies check the time on every reply; a voice session takes it
when it starts (sessions last at most a few minutes). Homepage chats are soft.

The voice no longer follows the tone: it is the learner's saved voice, else the site's voice
(`CLY_VOICE`, Charon by default). A saved teaching style is no longer used, and Personalise no
longer offers one. The test page's testing controls can still force a tone ("Auto" by default).

### 1.11.1 follow-up

The current frontend estimates foreground question activity before Cly opens and during explanations, pauses when hidden or idle, and retains the clock across voice reconnects on the same mounted question. The Live tone tool updates delivery at natural boundaries without changing the speaker. See [adaptive tone details](ADAPTIVE_TONE.md); the message-based estimate above is now only the legacy fallback.

## Not done yet

- A shared cap on simultaneous voice sessions across all reviewers (a coordinating Durable
  Object). Today each session that exceeds the Gemini Live limit is refused by Google and shows
  the voice error message.
- Friendlier wording of the voice rate-limit message in `server/live.mjs`.
