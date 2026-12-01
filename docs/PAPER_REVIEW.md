# Uploaded CAT 2025 Slot I paper — import and teaching test

The supplied [30-page Clymber PDF](../data/papers/CAT_2025_Slot_I_Full_Paper.pdf) is included unchanged. Its question references are in [cat2025-slot1-full.json](../data/papers/cat2025-slot1-full.json). The source is the user's uploaded document; this review does not authenticate it as an official IIM response sheet or adjudication.

Source SHA-256: `c9278117110472743a1d1ec7fbc8dd96a13e9ba390db037257f0da5473c31dd0`.

## Imported material

| Section | Original numbers | Count | Source pages | Reference review |
| --- | --- | ---: | --- | --- |
| VARC | 1–24 | 24 | 2–15 | 21 reviewed; Q6, Q14, Q16 need source clarification |
| DILR | 25–46 | 22 | 16–23 | All 22 supplied keys agree with independent constraint/calculation checks |
| QA | 47–68 | 22 | 24–28 | All 22 supplied keys agree with independent solutions |
| Answer key | 1–68 | 68 entries | 29–30 | Preserved as supplied; disputed entries are not silently changed |

The PDF groups some passages before the standalone verbal questions. The application sorts by the original question number and keeps full passage/set context with every applicable question. Options retain the source's A–D ordering. TITA questions remain typed-answer questions, without fabricated options.

The two DILR trade charts were visually inspected and transcribed into numeric tables with explicit importer rows and exporter columns. Tariff percentages and tariff amounts are separate tables. The tutor therefore receives the relevant chart data as text; this import does not require live computer vision. The PDF link remains available for comparison.

Mathematical expressions were checked against rendered pages, including radicals, interval endpoints, fractional options and nested exponents. All explicit expressions are covered by the repository's KaTeX parsing check.

## Source issues retained visibly

| Question | Issue | Tutor behavior |
| --- | --- | --- |
| VARC Q6 | The supplied key selects A, “borders of criminal responsibility,” while the passage says these contests divided the professionals. Their shared affinities are not clearly represented by the options. | Explain the mismatch; do not enforce A as an established unique answer. |
| VARC Q14 | The PDF flags disputed blank placement. Its key selects blank 3, while blank 1 provides a strong antecedent for “this need.” | Preserve the source key, explain the competing reading and avoid automatic grading. |
| VARC Q16 | The PDF flags more than one coherent order. The supplied 3142 is coherent; 3412 has a defensible summary/elaboration reading. | Explain why 3142 works without claiming every alternative is officially rejected. |

These flags are source review, not an official exam ruling. They remain useful for testing whether Cly handles uncertainty honestly, but should not count as single-answer accuracy benchmarks.

Two direction headings also have small range typos: the electronic-music passage says Q17–18 but contains Q17–20, and the final DILR set says Q43–45 but continues through Q46. All questions are included and linked to their full context. VARC Q3's selected summary contains a stronger phrase about aging than the passage expressly states; the explanatory reference points that out.

## What was checked

- Every number 1–68 appears once, with a distinct paper-specific ID. The old `q01`–`q15` trial remains separate.
- Every supplied key token was compared against the PDF answer-key pages. All MCQ keys refer to an existing option; TITA values are retained as strings.
- VARC explanations were reviewed against the supplied passage or sentence links, with no outside factual knowledge substituted for passage evidence.
- DILR checks used independent enumeration/calculation: one train-flow solution, two rating schedules, two terminal seating sequences, one tapping matrix, and exact tariff arithmetic. The train result was also checked under the weaker reading that only adjacent-segment totals must be multiples of ten.
- QA checks used algebra, exact fractions and finite enumeration where appropriate. For Q57, paid-day enumeration independently confirms the minimum payment of ₹38,400.
- Application checks verify that both text and voice instructions receive only the selected question's complete context. The public question list excludes answer keys, solutions and answer-bearing review notes.
- Hint mode continues to exclude hidden answer references. The PDF download is available only in authenticated local demo mode, not through the production website session adapter.
- Existing demo sessions gain the new paper without losing earlier chats or explicit understanding marks.

These checks support reference quality and software behavior. They do not establish the live model's recognition accuracy, latency, pronunciation or explanation quality.

## How to test

After updating and rebuilding, start Cly and open:

`http://localhost:8787/?bank=cat2025-slot1-full`

Choose Aditi or Rohan, then select a section and question. Click the Cly orb to open the same tutor panel used by the website integration. In mock mode the reply is an explicitly labelled saved reference. In Gemini mode a real text or voice request uses the configured API and its quota.

| Starting question | Reference result | Useful follow-up |
| --- | --- | --- |
| QA Q47 | D — 99 students | “Why do we subtract 21 from one shift and add it to the other?” |
| QA Q49 | A — the radical area expression | “Show why the two chords are on opposite sides and explain the height.” |
| QA Q53 | C | “Why can the correct option omit some feasible values?” |
| DILR Q25 | B — 70% | “Why must the B–C segment have 200 occupied seats?” |
| DILR Q43 | B | “Explain how tariff amount and tariff percentage give a trade value.” |
| VARC Q10 | D | “Why is performance-linked pay the relevant incentive here?” |

Ask for a short explanation, then a specific doubt, then a simpler explanation. Offer an incorrect intermediate step and check whether Cly corrects that step. Repeat by voice, interrupt it, ask it to show a symbolic equation, end voice and reopen the conversation. Check the saved equation and microphone cleanup.

Use `/test-cly.html` to record your own assessment. The automated runner `node test-cly.mjs` checks the local service and both test sets; it does not mark teaching quality as satisfactory.

## What “loaded for training” means here

This release adds reference material to the tutor application. Selecting a question supplies its text, passage/data, permitted key and reviewed explanation to the model request. It does **not** run fine-tuning, change Gemini's model weights or make the model learn automatically from a user's rating. No paid model inference was used for this import or its automated tests.

The immediate improvement is grounded explanations for this paper and a concrete evaluation set before integration. Review failed explanations and adjust the teaching reference or tutoring instructions based on those failures. Keep later papers separate when testing generalization.

For the deployed interface and remaining host connections, see [WEBSITE_DISPLAY.md](WEBSITE_DISPLAY.md) and [the integration guide](../integration/README.md).
