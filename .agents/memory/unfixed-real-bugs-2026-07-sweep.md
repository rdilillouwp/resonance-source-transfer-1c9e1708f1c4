---
name: Real bugs — 2026-07 full sweep (all resolved)
description: All items from the 2026-07 sweep are resolved. File retained for sweep methodology reference only.
---

## Status: All Resolved

All three items from the original 2026-07 sweep are confirmed fixed:

1. **`canonical-publication-decision.ts` fail-closed gap** — FIXED: `trustDegraded = true` is set at `finalization-gate.ts:5044`. Verified 2026-07-27.

2. **`final-answer-synthesizer.ts` ass.evidence crash** — FIXED: guard present at `final-answer-synthesizer.ts:2868` (`if (!(ass.evidence as unknown)) return ass`); line 2935 uses optional chaining `ass.evidence?.compositionHighTensions`. Verified 2026-07-27.

3. **`routes.ts` PDF export `length > 30` gate** — FIXED: resolved via canonical final-answer resolution.

## Sweep methodology (for future reference)

When a full unit sweep finds a potential bug: verify the claim against the current codebase before writing it up as an open finding. Many "bugs" found by static analysis or pattern matching are already guarded by code that the analysis missed. Write findings as "verified open" or "verified fixed", not "suspected".
