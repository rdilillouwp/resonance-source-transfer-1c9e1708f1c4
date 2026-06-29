---
name: PAR/non-decision advisory pipeline fix
description: Full fix map for personal_advisory_reflection sessions that were hard-withheld due to missing non-decision object; covers 8 enforcement points that each need PAR exclusions.
---

## The Core Problem

`personal_advisory_reflection` (grief, relationship, validation) sessions have no decision object. Every enforcement point that checks `detectDecisionShape !== null` or `hasCoreDecisionFields` blocked them.

## Fix Map (all 8 enforcement points)

1. **phase-controller.ts phase-gate guard**: `if (shape)` → `if (shape || _isParRouteForPhaseGate)`. PAR enters the advisory recovery block and calls `buildNonDecisionPersonalAdvisoryBody`.
2. **phase-controller.ts coerceToStrictWithholdCode**: PAR route treated as "has decision object" — bypasses `NO_DECISION_OBJECT` hard-withhold.
3. **phase-controller.ts cap-exhaustion path**: Same `non_decision_advisory_route` outcome branch added.
4. **final-answer-resolver.ts**: Same `coerceToStrictWithholdCode` fix; explicit `non_decision_advisory_route` type guard added.
5. **publication-state.ts Gate 1**: `eligibleForAdvisoryEscape` now accepts `isNonDecisionAdvisory` in addition to `detectDecisionShape !== null`.
6. **publication-state.ts Gate 2**: `isNonDecisionAdvisory` bypass returns `ADVISORY_R6_FIELD_PROJECTION_GAP` instead of checking `hasCoreDecisionFields`.
7. **personal-advisory-quality-gate.ts**: `hasDecisionShape` added as 6th arg; listicle check skipped when false (prose route does not need listicle expansion).
8. **finalization-gate.ts extractTrustInputsFromAI**: `qualityGateDegraded` excludes PAR route alongside ethics.

## Key Signatures Changed

- `runPersonalAdvisoryQualityGate(output, userInput, routeFamily, sessionId?, _callModelFn?, hasDecisionShape?)` — 6th arg is LAST after `_callModelFn`
- `runPersonalAdvisoryExpansionPass(..., hasDecisionShape?, callFn?)` — hasDecisionShape before callFn
- `buildNonDecisionAdvisoryArtifactStub` — new export from decision-recovery.ts
- `decidePublicationState` accepts `lockedRouteFamily?: string | null` in input

**Why:** Decision-shape detection was used as a universal proxy for "is this a responding session" but non-decision advisory routes are a valid response class that must be released as advisory.

**How to apply:** Any new enforcement point that checks `detectDecisionShape !== null` or `hasCoreDecisionFields` MUST also check `isNonDecisionAdvisory` or `lockedRouteFamily === "personal_advisory_reflection"`.
