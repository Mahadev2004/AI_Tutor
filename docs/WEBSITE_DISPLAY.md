# How Cly appears on the real website

Cly remains a companion beside the question the learner has opened. The standalone paper-testing page is a separate local host for trying the same tutor component before integration.

## On Clymber

- The learner opens a question in the existing practice or review page. Cly starts closed, with the original orb at the page edge.
- Clicking the orb opens the existing Cly panel. On desktop it docks beside the question; on a narrow screen it opens inline in the page.
- The panel contains the question label, conversation, compact composer and voice control. Typed explanations render equations symbolically. Voice can show an equation card while explaining it aloud.
- The existing selected-text **Ask Cly** action can open the same panel with the selected quote attached.
- The host supplies the signed-in learner and the current authorized question. Learners do not choose a demo profile or upload the question into the conversation.
- Closing Cly, changing question or leaving the relevant view stops active voice. Saved tutor conversations belong to the verified learner.

The host's current theme and panel spacing remain authoritative. The open mobile panel keeps its idle orb in the header and reserves room for the voice orb, so these controls do not cover the explanation.

## What is only on the local test page

The **Try your tutor** heading, Aditi/Rohan profiles, **Test paper** selector, section filter, original 15-question trial, and uploaded CAT full-paper bank are the standalone testing environment. They are not a replacement page to embed into the real website.

The full-paper test bank lets you inspect passages, data tables, answer choices and the original PDF, then ask Cly for an explanation. Its saved reference material gives the model context for that question; it does not retrain Gemini's model weights. Questions with a source/key ambiguity are labelled for review rather than treated as a single verified answer.

`/?preview=site` hides the standalone-only controls inside the Cly panel, such as its extra progress and preference controls. The surrounding test host still remains a test host; this URL is not a preview of the complete deployed Clymber website.

## Matching the deployed screenshot

The next website screenshot will let us compare the actual orb position, panel dimensions, typography, spacing and visible controls against the integration. No new screenshot has been supplied for that comparison yet, so pixel-for-pixel alignment is not claimed.

The complete host still needs the integration described in [the integration guide](../integration/README.md), including its real authentication, notes loader and any existing history/usage controls. Updating this repository does not by itself deploy the tutor on clymber.in. The uploaded VARC/DILR test questions also do not automatically broaden the currently reviewed production website adapter, whose supported host contexts remain QA practice and submitted CAT QA review.
