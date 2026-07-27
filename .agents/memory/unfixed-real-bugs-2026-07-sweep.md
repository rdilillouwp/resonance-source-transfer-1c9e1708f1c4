---
name: Unfixed real bugs found in full unit sweep (2026-07)
description: Originally two bugs open; both resolved as of 2026-07-27. File retained for historical context — delete if no longer useful.
---

All three items originally in this file are now resolved:

1. **`canonical-publication-decision.ts` fail-closed gap** — was reported but re-verified 2026-07-27: `trustDegraded = true` is already set at `finalization-gate.ts:5044`. Not an active bug.
2. **`final-answer-synthesizer.ts` ass.evidence.compositionHighTensions crash** — guard already present at line 2868 (`if (!(ass.evidence as unknown)) return ass`); line 2935 uses optional chaining `ass.evidence?.compositionHighTensions`. Not an active bug.
3. **`routes.ts` PDF export `length > 30` gate** — resolved 2026-07-10 via canonical final-answer resolution.

**This file is stale and can be deleted.**
