# Upgrade to Cly tutor 1.2.0

## New in 1.2.0: uploaded full-paper test

The local host now includes the supplied CAT 2025 Slot I paper, all 68 questions, its answer key, full reading passages, data-set context and original worked explanations. The original 15-question trial remains separate. The paper, section and source-PDF controls belong only to the test host; this update does not replace the deployed Clymber interface.

Update the checkout, run `npm ci` and `npm run build`, then restart the service. Open `http://localhost:8787/?bank=cat2025-slot1-full`, choose a demo profile and select a section. Existing demo sessions receive the new references on refresh, without deleting old conversation/progress records. No database reset is required.

VARC Q6, Q14 and Q16 have explicit source-review notices. The supplied keys are preserved, but these items are not presented as uniquely verified answers. The other 65 questions have reviewed reference explanations. See [PAPER_REVIEW.md](docs/PAPER_REVIEW.md) for provenance, checks and useful test cases.

The runtime supplies only the selected question's passage/data, options and references to each model session. This is not fine-tuning or model-weight training, and no real Gemini inference was run to import the paper. Real speech and teaching quality remain your live test.

The closed mobile rail now has reserved space in the standalone host so long passages and tables stay readable. The Cly tutor component and website wrapper retain the existing interface. The next deployed-site screenshot can be used to check exact host styling; see [WEBSITE_DISPLAY.md](docs/WEBSITE_DISPLAY.md).

## Previous upgrade: 1.1.0

This release adds website teaching-material adapters and symbolic equation display, while restoring the original closed Cly orb/panel entry. The standalone 15-question host remains available for testing. Updating this repository does not deploy the changes to the live Clymber website.

## Existing local installation

1. Stop the running tutor with **Ctrl+C**. Keep your private `.env` and back up `runtime/cly.sqlite` if it contains conversations you need.
2. Update the checkout or replace the application files with the new release, preserving `.env` and `runtime/`.
3. Use **Node.js 24**, then run:

   ```bash
   npm ci
   npm run build
   ```

4. Start `npm run start:mock` for a key-free interface check, or `npm start` for the configured Gemini service. Windows users can use `start-mock.bat` or `start-cly.bat` after rebuilding.
5. Open **http://localhost:8787**, choose a demo profile and click the **Cly orb at the right edge**. Closed-first is now the default; the panel is not missing.

Always rebuild after a source update. The launchers only build when `dist/` is absent and cannot detect an outdated existing bundle.

No key change is required solely for this upgrade. Real Gemini requests still depend on the key's model access and quota. Mock mode does not provide real voice or prove Gemini access.

## Equations and stored data

Written explanations now render LaTeX fractions, powers, subscripts, roots and multiline expressions in the existing conversation. Voice can call `show_math` to display the exact symbolic equation while speaking naturally. There is no separate equation dashboard.

The SQLite store automatically adds `cly_messages.math_json` when an older tutor database opens. Text, transcripts and explicit progress remain in the existing database; new voice equation cards are saved with their assistant turn. No destructive database reset is part of this upgrade.

After a real voice response, reopen the conversation and check that its equations remain visible. Also test interruption and End voice. Automated or mock checks do not certify mathematical accuracy, voice quality or whether a real Gemini model reliably invokes the display tool.

## Complete Clymber website

Follow [integration/README.md](integration/README.md) for the full installation table and environment configuration.

Copy the updated component subtree to its separate `cly-tutor` namespace, including `ClyMathText`, `cly-math-segments` and `cly-companion-contract`. Copy the wrapper, audio modules, shared API/math types and public assets. Install **all** bridge helpers: `resolve-cly-question`, `question-bridge`, `site-materials`, `website-question-materials`, `site-note-source` and `connect-cly`, plus the Next.js bridge route. An old two-file bridge installation is incomplete for this release.

Use `ClyTutorMount` or its `ClyCompanion` export with the original handle/context entry. Keep the host's selected-text handoff, availability checks and DashboardShell panel provider. The wrapper bridges the existing panel state; it does not introduce another layout owner. The original closed orb, composer and desktop/mobile access stay in place. The standalone's extra progress, preferences and send-button controls are explicitly enabled only by its demo host.

A mobile overlap correction hides the floating edge rail while the inline panel is open. The orb remains in the header or the existing voice slot, so it does not cover the conversation. Check the layout in the complete site's theme.

The wrapper offers slots for actual host Past chats and Usage controls. Those controls still depend on the host's own records and accounting. This release does not migrate old chat history or billing, automatically include new tutor conversations in old history, or reveal/end an active attempt.

### Material already connected by the adapter

The server binding uses the website's existing question loaders and answer-access modes. It reads authored QA hints/solutions and available CAT QA option explanations after authorization. It does not restrict site questions to the 15 demo IDs. The current reviewed scope is QA practice and submitted CAT QA review, with text-only question evidence.

### Separate notes source still needs the real host loader

The supplied export omitted the notes/CMS implementation. `site-note-source.ts` therefore exports a typed `ClySiteNoteResolver` value that is explicitly `undefined`. Bind it to the actual website's authenticated notes loader and check learner/course permissions there.

Set `CLY_REQUIRE_SITE_NOTES=true` on the **Next.js host** if this connection is required. An unconfigured source then prevents bootstrap; a connected source with no relevant allowed note may still return `question_only`. This flag does not connect a CMS by itself. The integration guide documents the exact input, return shape and excerpt limits.

Materials reload on question bootstrap, reopen or `refreshKey` change. Their content participates in the question version. This makes updated site material available without training the model, but does not continuously refresh an already-open panel.

## Release checks

Run `npm test`, `npm run build` and the local `/test-cly.html` checklist. The repository also includes browser tests and an integration typecheck against contracts from the partial host export. See [TEST_REPORT.md](TEST_REPORT.md) for the checks actually performed and their limits.

The complete website still needs its own build, signed-in access tests, desktop/mobile visual check and a real Gemini text/voice session after the notes loader and proxy are configured. No live Clymber deployment or real Gemini teaching-quality result is claimed by this package.
