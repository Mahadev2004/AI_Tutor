# 1.13.0: voice choices

Learners hear **Achernar** (soft and calm) by default. In Personalise they can switch to one of
two other voices, **Charon** or **Kore**. No other voice is offered or accepted.

| Voice | When |
| --- | --- |
| Achernar | default for every learner, every tone |
| Charon | if the learner picks it in Personalise |
| Kore | if the learner picks it in Personalise |

- The list and the default are in [server/public-config.mjs](../server/public-config.mjs)
  (`VOICES`, `DEFAULT_VOICE`). The health endpoint reports them, and the panel shows only these.
- The tone still changes by itself with time on the question; the voice never follows the tone.
- `CLY_VOICE` can set a different default (Charon or Kore). Any other value stops the Node service
  at startup with a clear message; the Worker ignores it and uses Achernar.
- A learner who saved another voice before 1.13.0 (for example Puck) now hears Achernar, and
  Personalise shows "Default (Achernar)" for them. Their other saved preferences are kept.
- `npm run check:voice -- --connect --compare-voices` now checks the configured voice and one
  alternative from this list.
