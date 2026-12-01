# Cly homepage entry — design QA

Date: 2 December 2026

Release: 1.4.0

Scope: the Cly launcher and companion on the signed-in homepage, its progress/last-doubt flow, and the isolated local test host. The complete Clymber dashboard was not recreated or deployed.

## Reference and evidence

The selected reference is the user's `IMG-20261201-WA0026(1).webp`: the closed curved right-edge rail with the original purple **Need help?** orb. The requested location is the page after student login. The existing website screenshots continue to guide the shared open panel; this release adds homepage content within that component.

The reference and actual rendered closed-state capture were opened and compared together. The edge-rail crops were normalized to the same height for visual review, with the different host backgrounds kept visible. The original orb asset, SVG rail, border/shadow treatment, 64 px idle orb and panel geometry were retained. Native orb motion means its exact lighting/pose changes between captures. The private reference and combined comparison remain outside the public repository because the source screenshot contains the real website account view.

Implementation-only browser captures:

- [Closed homepage entry](docs/screenshots/cly-dashboard-closed.jpg)
- [Homepage overview with a saved doubt](docs/screenshots/cly-dashboard-overview.jpg)
- [Resumed question discussion](docs/screenshots/cly-dashboard-resumed.jpg)
- [Fresh learner with no saved doubts](docs/screenshots/cly-dashboard-empty.jpg)
- [390 px homepage panel](docs/screenshots/cly-dashboard-mobile.jpg)
- [320 px homepage panel and composer](docs/screenshots/cly-dashboard-small-mobile.jpg)

These are rendered app captures, not generated images. Desktop captures use the test page's real 1440 × 800 iframe viewport, scaled to fit the browser. Other inspected sizes were 1366 × 900, 390 × 844 and 320 × 740. The surrounding page is explicitly a test host. Demo names and tutor activity are separate from the real learner in the source screenshot.

## Visual review

| Area | Result |
| --- | --- |
| Closed access | Same curved rail and original orb at the right edge. Homepage shows Need help? immediately, with Cly closed. It remains available after earlier question activity. |
| Open panel | Shared white Cly panel, Montserrat, violet theme, existing dock widths/offsets and compact composer. No new global dashboard layout. |
| Header | Cly / Your progress, Past chats, New chat and Close. Your progress fits the 448 px compact desktop panel: subtitle client and scroll widths both 86 px. |
| Initial overview | A greeting, one clear source notice, saved progress facts, self-assessment qualification, last-doubt card and relevant next actions. Unknown website data is not rendered as zero. |
| Continuity | Last doubt contains a topic, question label, date and status; no previous solution is placed on the homepage. Continue opens the actual prior question discussion and Back to progress returns. |
| Source distinctions | Unconfigured website data is labelled as saved Cly activity only. Backend/adapter tests additionally cover partial and complete signed snapshots. Real whole-site data was not claimed in the preview. |
| Mobile layout | Existing inline panel, header orb, wrapping controls and scrollable conversation. Closed rail does not cover the open conversation. At 320 px the document client/scroll widths were both 305 px; panel widths were both 271 px. |
| Composer and voice | Text input and Usage remain reachable on narrow screens. Voice is visibly disabled in explicit mock mode. No active Gemini state or microphone quality was fabricated. |

## Findings and corrections

| Finding | Severity | Correction and verification |
| --- | --- | --- |
| An empty New chat created after the last doubt could take priority when Continue opened that question | P1 | Added a one-time authorized last-doubt opening option. Manually checked discussion → empty New chat → homepage → summary → Continue; the actual earlier discussion was restored. HTTP tests also cover hint filtering and user authorization. |
| The first overview repeated the same tutor counts and source limitation in multiple blocks | P2 | Removed the duplicate summary paragraph. Kept one source notice, one progress block and the last-doubt card. Recaptured desktop: all three next-action chips fit above the composer. |
| Desktop-to-phone resizing could leave the lower part of the inline panel below the outer page's current scroll position | Review note | This is normal page-flow behavior, not overflow. Verified the composer is reachable by ordinary focus/scroll and captured the complete 320 px panel after focusing the input. No layout mutation was needed. |

No unresolved P0, P1 or P2 issue remains within this homepage Cly scope. Pixel-identical rendering of the surrounding website is outside this scope because the complete host is not present.

## Interaction and engineering verification

The mock browser run verified the immediate closed launcher, initial overview, actual practice discussion, a later empty New chat, Back to progress, a user-requested summary, correct question/chat continuation, and returning to the overview. The summary did not change the displayed two-question count or last-doubt topic. Homepage Past chats contained the homepage summary only, and Usage identified its homepage scope.

Switching from Aditi to Rohan closed Cly and removed Aditi's visible records. Rohan's overview showed zero saved discussions and no last doubt. Returning to Aditi restored her own closed homepage entry. At 320 px, the Past chats dialog opened and Escape dismissed it without closing the tutor; the composer remained usable. Reopening the homepage placed the refreshed overview at the top.

The inspected error log contained no application-origin errors; browser-extension metadata errors were excluded. The full automated suite passed **212/212**, and frontend/integration typechecks plus the production build passed after the final UI changes. The separate Playwright suite gained a homepage continuity regression but was not rerun here.

The signed dashboard bridge, voice capability, snapshot limits, persistence and session queue were verified through automated tests. The complete website's authentication/theme build and real overall-progress loader binding require its own host environment. Live Gemini voice, physical microphone release and teaching quality were not tested in the mock preview.

## Final result

passed
