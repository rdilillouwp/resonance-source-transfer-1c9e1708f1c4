---
name: PAR override confidence must use ROUTE_LLM_CONFIDENCE_THRESHOLD
description: The PERSONAL_LIFE_CAREER_OVERRIDE block must set bestScore using ROUTE_LLM_CONFIDENCE_THRESHOLD+0.01, not ROUTE_FAMILY_CONFIDENCE_THRESHOLD+0.01, or car-01 class prompts fail the isAmbiguous/decisiveness check.
---

## Rule
When any route-override block promotes a session to `personal_advisory_reflection` (or any other family), the minimum confidence floor must be `ROUTE_LLM_CONFIDENCE_THRESHOLD + 0.01` (currently 0.66), **not** `ROUTE_FAMILY_CONFIDENCE_THRESHOLD + 0.01` (currently 0.26).

Using the lower threshold sets confidence to ≤0.26 which fails `isAmbiguous` checks and any test that asserts `confidenceScore >= ROUTE_LLM_CONFIDENCE_THRESHOLD`.

**Why:** `ROUTE_FAMILY_CONFIDENCE_THRESHOLD = 0.25` is the bare minimum for routing logic. `ROUTE_LLM_CONFIDENCE_THRESHOLD = 0.65` is the decisiveness bar that determines `isAmbiguous`. Override hints are meant to decisively reclassify, so they must clear the higher bar.

**How to apply:** In any `if (bestFamily === "X") { ... bestScore = Math.max(...) }` override block, use `ROUTE_LLM_CONFIDENCE_THRESHOLD + 0.01` as the floor, not `ROUTE_FAMILY_CONFIDENCE_THRESHOLD + 0.01`.
