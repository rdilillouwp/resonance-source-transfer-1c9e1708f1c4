---
name: default-PAR obligations softening
description: Rule 7 (default_par) in response-obligations.ts now hard-requires only concrete_action; A3 gate uses hardRequiredElements vs recommendedElements; binary-choice signal patterns and downstream quality-gate behavior.
---

## Rule 7 default_par — softened obligations

`deriveResponseObligations()` Rule 7 now returns:
- `hardRequiredElements: ["concrete_action"]`
- `recommendedElements: ["conditional_reasoning", "decision_boundary"]`
- `requiresConditionalReasoning: false`, `requiresDecisionBoundary: false`, `requiresConcreteAction: true`
- `derivationReason: "default_par"`
- `intent: "direct_recommendation"` (kept to avoid taxonomy migration)

Rules 1–6 remain unchanged — all explicit-signal paths still hard-require the full structural set.

## BINARY_CHOICE_SIGNALS patterns (4 total)

```typescript
/\bshould\s+I\s+(?:\w+\s+){0,4}or\b/i,        // "Should I X or Y"
/\b(?:I|we)\s+should\s+(?:\w+\s+){0,4}or\b/i, // "I should try X or Y" (indirect voice)
/\b(?:stay\s+or\s+leave|leave\s+or\s+stay|quit\s+or|accept\s+or)\b/i,
/\b(?:take\s+the\s+(?:offer|job|deal)\s+or|go\s+or\s+(?:not|stay))\b/i,
```

**Why the second pattern matters:** Relationship prompts like "I don't know if I should try to fix things or walk away" have indirect word order ("I should X or") that the first pattern misses. Without the second pattern they fall to default_par and get softened treatment.

## A3 gate changes (output-contract-gate.ts)

- `A3Diagnostics` interface added to `OutputContractGateResult` (attached when `routeFamily === "personal_advisory_reflection"`)
- `CONCRETE_ACTION_RX` regex detects concrete actionable content
- A3 only pushes to `failedAssertions` for missing `hardRequiredElements`; missing `recommendedElements` go to `a3Diagnostics.missingRecommendedElements` only
- Repair function logs when inert (byte-identical body after listicle strip)

## M-10 fast-pass behavior change

The gate condition at `personal-advisory-quality-gate.ts:1077` fires on `hasDirectionalContent || structureResult.passesStructureCheck`. Under default_par, a binary-career prompt with only concrete_action now passes the structure check → `binaryCareerFastPass: true`, no expansion. This is correct — concrete action is sufficient under default_par.

**How to apply:** Tests asserting `binaryCareerFastPass: false` for prompts without "or" must be updated to expect `true` if the output has concrete action.

## answer-discard-sites.json shift after DIP insertion

Adding ~50 lines to `persist-terminal-outcome.ts` before the `buildTerminalDecisionEvidenceFromSession` call shifts entries at [1758, 1866, 2311] to [1804, 1914, 2358] — a +46–48 shift exceeding the ±40 context-window. The update-contexts script alone is insufficient; Python line-remap is required for those 3 entries.

**Why:** update-contexts only fixes `contexts[]` strings, not `lines[]` values. When the shift exceeds ±40 lines, context-based fallback also fails.
