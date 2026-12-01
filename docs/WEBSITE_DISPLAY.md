# How Cly appears on the real website · 1.4.0

Cly is available on the signed-in homepage and beside the question the learner has opened. The supplied screenshots—closed edge orb, empty panel and conversation—guide the component's presentation. The local Dashboard/Practice pages run that component before integration; they are not a replacement for the full Clymber dashboard.

## Homepage after student login

The homepage keeps the same curved right-edge rail and purple **Need help?** orb shown in the latest screenshot. It starts closed, with that label immediately visible. Opening it shows **Your progress**, the learner's recorded progress overview and their last doubt. No microphone or spoken response starts automatically.

The learner chooses **Continue last doubt**, **Summarize my progress**, **What should I work on next?**, or **Ask something else**. Continue rechecks question access and opens the existing conversation; **Back to progress** returns to the homepage flow. The opening view does not reveal a previous solution. Homepage chats have their own saved history, feedback, retry and Usage.

The local demo explicitly reports activity saved in Cly. On the real website, `ClyDashboardMount` can also use the host's authenticated overall-progress snapshot after `site-dashboard-source.ts` is bound. Missing measurements are not shown as zero, partial sources are labelled, and understanding marks remain self-reported. See [the homepage integration guide](DASHBOARD_INTEGRATION.md).

## What matches the screenshots

| Part | Version 1.4.0 behavior |
| --- | --- |
| Typography and color | Montserrat, the bright `#5036ff` violet, a white panel and pale learner-message bubbles. The standalone font is served locally. |
| Closed entry | The original orb asset and curved edge rail. Homepage shows “Need help?” immediately; the existing question-page nudge still appears after three minutes while closed and before the learner has asked. |
| Panel geometry | Existing panel widths, responsive breakpoints, desktop offsets, orb size, padding and compact composer. The screenshot's enlarged display scale is not used to inflate the component. |
| Header | Cly, `Your progress` on the homepage or a compact question label, Past chats, New chat and Close. The website supplies its own question label. |
| Empty explanation view | “What would you like help with?” and the three screenshot-aligned prompts listed below. |
| Conversation | Right-aligned learner bubbles, readable tutor text and symbolic equations, feedback, eligible Try again and follow-up chips. |
| Composer/footer | One compact text input, Enter-to-send, the violet voice button, the existing accuracy reminder and Usage. |

In explanation mode the three starters are **Take me through the solution step by step**, **Is there a faster way to solve this?**, and **What should I remember for questions like this?** Hint mode uses question-understanding and first-step hints instead. The bridge propagates the authorized mode; the website wrapper defaults to hint prompts before connection or when an older bridge omits the mode. The server still enforces which solution material is available.

The original desktop dock and inline mobile placement remain. On a narrow screen, the open panel hides the floating edge rail and keeps the idle orb in its header or the existing voice slot during voice. Compact headers keep the controls usable at small widths. Final rendering also depends on the complete host's theme and layout; the screenshots and partial source export do not establish a pixel-identical full-site deployment.

## Controls that use saved data

- **Past chats** lists the current learner's nonempty tutor conversations for this question. Selecting one restores it in the panel so the learner can continue.
- **Helpful / not helpful** feedback is saved per reply, can be changed or cleared, and is separate from marking a question understood.
- **Try again** appears only for the latest eligible completed text reply. A successful retry replaces that answer and clears its feedback without increasing the learner-message or doubt count. A failed retry leaves the existing reply intact. This control does not regenerate voice replies.
- **Usage** displays saved activity for the current question: conversations, learner/tutor messages and text/voice replies. It does not estimate API tokens, charges, remaining quota or full-site usage.

The host can replace the default Past chats and Usage controls through `renderHeaderActions` and `renderFooterActions`. Existing Clymber history and billing records are not automatically migrated or combined with the tutor service's records.

## How it fits the website

The learner opens an existing practice or review question, then clicks the closed Cly orb. The current selected-text **Ask Cly** action opens the same panel with the quote attached. The host supplies the signed-in learner, authorized question and allowed material; the learner does not select a demo profile or upload the question into chat.

The wrapper keeps the host's availability/entitlement checks, dashboard panel state and slots. Closing Cly, changing question or leaving the relevant view stops active voice. Saved tutor records remain scoped to the verified learner. Written mathematics uses the existing conversation, and real Gemini voice can call `show_math` to display exact symbolic equations while explaining them.

## Try it locally at desktop and mobile sizes

Start the service and open **http://localhost:8787/test-cly.html**. Expand **Preview the website-style Cly panel at desktop and mobile sizes**, choose **After login · Dashboard** or **Question · Practice**, then a **Preview size**:

| Preset | Viewport |
| --- | --- |
| Desktop | 1440 × 800 |
| Laptop | 1366 × 900 |
| Phone | 390 × 844 |
| Small phone | 320 × 740 |

Choose Aditi or Rohan inside the frame and open the orb. Test the empty panel, a reply with equations, feedback, New chat/Past chats, retry and Usage. The frame uses the same tutor service and saved demo profiles as the main tab; it scales to fit the test page while retaining the selected viewport. Mock mode checks layout and saved interactions without a key. Real microphone recognition, playback and teaching quality need a separate Gemini session.

The panel is clean by default. Select **Show testing controls** outside Cly, or open `/?controls=test`, to add progress marks, language/voice selectors and the extra Send button. The older `/?preview=site` URL still starts clean. You can ask “How am I doing?” without enabling extra controls.

The local **Dashboard/Practice** switch, demo profiles, **Test paper** selector, section filter, original 15 questions and uploaded 68-question paper belong only to this test host. Their passages, tables and references supply question context; they do not train model weights. These controls and banks are not the page to embed on the real website.

## Integration still required

Follow [the integration guide](../integration/README.md) in the complete website, including its real authentication, question loaders, notes source and proxy. Preserve the host's compatible Montserrat/theme tokens and copy Cly's scoped styles rather than replacing the entire site stylesheet.

Updating this repository does not deploy the tutor on clymber.in. The uploaded VARC/DILR test questions do not broaden the reviewed production adapter automatically; its supported host contexts remain QA practice and submitted CAT QA review. See [TEST_REPORT.md](../TEST_REPORT.md) for the checks actually recorded, separate from the manual checks suggested here.
