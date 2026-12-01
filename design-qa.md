# Cly screenshot alignment — design QA

Date: 1 December 2026  
Release: 1.3.0  
Scope: the existing Cly companion and its local test host; the surrounding Clymber dashboard was not recreated or deployed.

## Reference and comparison

The user supplied three website captures: `IMG-20261201-WA0026.jpg` (closed rail/orb), `IMG-20261201-WA0029.jpg` (empty panel), and `IMG-20261201-WA0032.webp` (answered conversation). All were opened and inspected. The original exported component and its Montserrat font references were also checked.

The source captures have an enlarged physical display scale, approximately 1.4×. Existing source geometry was retained rather than treating screenshot pixels as CSS pixels. The primary open-state comparison uses the existing 576 px panel at a 1440 × 800 CSS viewport. Reference and implementation panel crops were normalized to the same component width and compared together in two side-by-side images, one empty and one answered. Source images and the combined reference comparisons remain outside the public repository because they include the user's actual website account view.

Implementation-only evidence is checked in:

- [Empty Cly panel](docs/screenshots/cly-empty.jpg)
- [Answered Cly panel](docs/screenshots/cly-reply.jpg)
- [390 px phone panel](docs/screenshots/cly-mobile.jpg)
- [320 px phone panel](docs/screenshots/cly-small-mobile.jpg)

The browser host was approximately 1363 × 936 CSS pixels; the test page's real iframe viewport provided the desktop and phone sizes. These are actual rendered app captures, not generated design images. The empty-state screenshot has a focused composer. Voice is visibly disabled in the explicit mock preview; its active Gemini state was not fabricated for comparison.

## Visual review

| Area | Result |
| --- | --- |
| Layout and geometry | Existing 784/576/448 px desktop sizes, 32 px vertical offsets, dock breakpoints, curved rail, 64 px idle orb and compact composer preserved. Main reference comparison was at 576 px. |
| Typography | Montserrat matches the original host's documented body font. The local variable font is bundled with its license; sizes and weights were reviewed against the normalized capture. |
| Colors and surfaces | Bright violet `#5036ff`, pale blue-lavender learner bubbles, white panel, light borders and muted copy match the supplied interface. |
| Assets | Original orb and rail retained. No screenshot pasted into the interactive UI. Existing icon family retained. |
| Header and controls | Cly/current question, Past chats, New chat and Close match the reference. Compact desktop header no longer truncates the short question label. |
| Opening content | Heading, explanatory copy and all three explanation starters match the screenshot. Authorized hint mode has appropriate alternative prompts. |
| Reply presentation | Learner bubble, tutor prose, symbolic mathematics, feedback, latest-text retry and follow-up chips render in the same conversation. Mock answer text differs from the reference by design and is labeled as mock. |
| Composer and footer | Compact input, Enter-to-send, voice control, accuracy reminder and Usage retained. Testing-only extras are off by default. |
| Responsive behavior | Desktop dock becomes the existing inline mobile panel. Mobile header uses two rows; prompts wrap. Composer, close/history controls and footer remain accessible at 390 and 320 px. Empty input placeholders do not introduce a scrollbar; entered text retains normal overflow behavior. |

## Findings, corrections and recapture

| Finding | Severity | Correction and verification |
| --- | --- | --- |
| Test host used a different font and muted violet | P2 | Bundled Montserrat and aligned the theme tokens. Recaptured and compared the empty and answered states. |
| Compact header truncated the question label | P2 | Reduced only compact header gaps and action-pill padding. Rechecked: question-label client and scroll widths both 86 px. |
| Required history/reply actions were missing or absent in the default test view | P1 | Implemented authenticated saved chats, per-reply feedback, safe text retry and scoped Usage. Verified successful interaction and persistence. |
| Continued older chat was replaced on close/reopen by a newer-created empty chat | P1 | Resume order now uses visible activity or creation time. Added a regression and manually repeated restore → follow-up → close → reopen. The continued chat remains selected. |
| Test host produced 15 px horizontal overflow at 320 px with a vertical scrollbar | P2 | Removed the body's rigid 320 px minimum. Recaptured: document client/scroll widths are both 305 px; panel client/scroll widths are both 271 px. |
| Collapsed responsive preview could keep its tutor document active | P1 | Remove the iframe source on collapse and reload on reopen. Observed `src=null`, then the expected preview URL and usable Cly orb after reopening. |

All listed findings were resolved before publication. There are no remaining P0, P1 or P2 findings within the scoped screenshot/UI task.

## Interaction checks

The mock browser run checked closed/open Cly, the three starter prompts, mathematical reply rendering, feedback, retry without duplicate learner counts, Usage, New chat, Past chats restoration, a follow-up in a restored chat, and reopening that continued conversation. At phone width, Past chats fits the viewport and Escape closes its dialog without closing Cly. The local responsive preview unloads and reloads its document correctly.

The inspected browser error log had no application-origin errors. It contained browser-extension metadata errors unrelated to the app. The current unit/HTTP suite passed 186/186, and frontend/integration typechecks plus the production build passed. The separate Playwright suite was updated but not rerun in this release.

## Boundaries

The screenshots supplied only desktop states, so mobile changes follow the existing component behavior and are verified for usability rather than pixel identity with an unavailable mobile reference. Live Gemini audio, physical microphone release, teaching quality, full website theme integration and deployment remain outside this visual acceptance run. The native voice button's disabled mock state and the mock response label are intentional. Follow-up questions are relevant generic prompts, not hard-coded mathematical questions copied into every conversation.

## Final result

passed
