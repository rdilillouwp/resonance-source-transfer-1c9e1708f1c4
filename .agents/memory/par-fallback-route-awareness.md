---
name: PAR fallback route-awareness fix
description: buildAnswerabilityFallbackAdvisory is now route-aware; the dead Task #1282 guard for PAR sessions is live
---

## Rule
`buildAnswerabilityFallbackAdvisory(userInput, routeFamily?)` must receive `routeFamily` at every call site.
When `routeFamily === "personal_advisory_reflection"`, it returns the PAR body (heading `## Advisory — Personal Reflection`).
All other routes get the generic decision template (`## Advisory — Conditional Analysis`).

**Why:**
The generic decision template was always detected by `isQuestionBlindTask1282Fallback` (correct for non-PAR).
But PAR sessions hit the same dead guard, causing grief/relationship prompts to stochastically withhold
when `shouldApplyTask1282Fallback` fired. The fix is a route split in the function, not a guard removal.

**How to apply:**
- `isQuestionBlindTask1282Fallback` in `terminal-answer-guards.ts` has an explicit early-exit:
  `normalized.startsWith("## advisory - personal reflection") === false` — the PAR heading bypasses the generic check.
- `assertParFallbackInvariant` enforces: ≥750 chars, no forbidden refusal strings, no generic decision phrases.
- Any future route family that needs a custom fallback body follows the same pattern: new branch in
  `buildAnswerabilityFallbackAdvisory`, new `startsWith` exclusion in `isQuestionBlindTask1282Fallback`.
