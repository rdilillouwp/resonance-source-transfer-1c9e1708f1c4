---
name: assemblePsychHypothesisContext output format
description: Hypothesis lines are prefixed with "- " bullet; tests must use includes() not startsWith() when searching for the [HYPOTHESIS — ...] tag
---

## Rule

`assemblePsychHypothesisContext` renders each hypothesis as:

```
- [HYPOTHESIS — status: active, confidence: 72%] Hypothesis text here.
```

The `- ` bullet prefix is prepended at `lines.push(\`- ${line}\`)` (psych-hypothesis-engine.ts ~line 904).

**Why:** The HARD GUARD inside the function checks `line.startsWith("[HYPOTHESIS — status:")` on the raw `line` variable (before the bullet is prepended). So the guard fires correctly, but the string actually pushed to `lines` has a leading `- `. Tests that use `l.startsWith("[HYPOTHESIS — status:")` will find 0 matches.

**How to apply:**
- When filtering assembled context for hypothesis lines, use `l.includes("[HYPOTHESIS — status:")` not `l.startsWith(...)`.
- When asserting that a hypothesis appeared, check `result.includes("[HYPOTHESIS — status:")`.
- The full format is: `- [HYPOTHESIS — status: <status>, confidence: <N>%] <hypothesisText>`
