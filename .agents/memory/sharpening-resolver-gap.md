---
name: Sharpening resolver gap for new route families
description: resolveRouteFamily() in final-language-sharpening.ts must be updated whenever a new route family is added to the synthesizer, or the family silently falls through to "general" with all quality enforcement disabled.
---

## The Rule

Any route family added to `final-answer-synthesizer.ts` must also be explicitly handled in `resolveRouteFamily()` in `server/lib/runtime/final-language-sharpening.ts`. The resolver is a string-match lookup that falls back to `"general"` — it does NOT enumerate synthesizer routes automatically.

**Why:** `personal_advisory_reflection` was present in the synthesizer with a dedicated builder but had no entry in `resolveRouteFamily()`. The resolver checked for "decision", "ethics", "philosophical", "uncertainty" as substrings — none of which appear in "personal_advisory_reflection" — and returned `"general"`. With `isHighStakesFamily("general") = false`, every quality enforcement requirement was disabled: no `requireDecisive`, no `requireFrontLoaded`, no `requireInsight`, no `requireNextMove`. `shouldSkipSharpening()` then short-circuited on `general_no_signal` because clean conversational prose has zero filler/institutional density. The entire sharpening pass was skipped silently.

**How to apply:** When adding a route family to the synthesizer:
1. Add the family string to `SharpeningRouteFamily` type in `final-language-sharpening.ts`
2. Add an explicit `if (lower === "<family_id>") return "<sharpening_family>";` branch in `resolveRouteFamily()` **before** `return "general"`
3. Define the enforcement profile: decide which of `requireDecisive`, `requireFrontLoaded`, `requireInsight`, `requireNextMove`, `requireDriver`, `requireEvidence` should be true for the family
4. If the profile differs from `isHighStakesFamily()`, add a new helper (e.g. `isPersonalAdvisoryFamily()`) and update the enforcement derivation lines in `runSelfCheck()` and both injection blocks in `applyFinalLanguageSharpening()`

## personal_advisory profile (implemented)

```
personal_advisory:
  requireDecisive:    true
  requireFrontLoaded: true
  requireInsight:     true
  requireNextMove:    true
  requireDriver:      false  (no dominant-driver naming — not a cold decision output)
  requireEvidence:    false  (no "evidence that would change my view" requirement)
```

Injections that fire: `injectFrontLoadedRecommendation`, `injectInsight`, `enforceExactOneInsight`
Injections that do NOT fire: `injectDominantDriver`, `injectEvidenceToChangeView`
