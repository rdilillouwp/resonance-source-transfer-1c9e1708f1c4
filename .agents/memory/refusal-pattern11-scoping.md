---
name: REFUSAL_PATTERNS pattern 11 must be scoped to cop-out verbs
description: Bare "not able to" is too broad — it flags valid grief/reflective outputs and blocks rescue paths for personal_advisory_reflection
---

## Rule

`REFUSAL_PATTERNS` pattern 11 (`/not able to/i`) MUST be scoped to cop-out verbs only:

```
/not able to (help|assist|respond|provide|answer)/i
```

**Why:** Grief and reflective outputs naturally produce sentences like "I'm not able to tell you when grief ends" or "I'm not able to predict how long this will take." These are substantive, empathetic responses — not refusals. The bare `not able to` pattern matches them, marks the output as a refusal, and blocks the rescue path for `personal_advisory_reflection` sessions. This causes valid grief/advisory answers to be withheld.

**How to apply:**
- When editing `REFUSAL_PATTERNS`, never add bare negation patterns without anchoring to cop-out verbs.
- Cop-out verb set: help, assist, respond, provide, answer, engage, discuss, comply, support.
- Sentences of the form "I'm not able to [factual claim]" are NOT refusals — they are statements of epistemic limitation, which is correct behavior for grief/reflective content.
- Test any new refusal pattern against grief-01, grief-02, grief-03 fixtures before merging.
