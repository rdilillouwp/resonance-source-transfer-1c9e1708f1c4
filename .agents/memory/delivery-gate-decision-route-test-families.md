---
name: Delivery-gate decision-route test families
description: Which lockedRouteFamily values trigger isDecisionRoute=true in resolveCanonicalRouteAuthority, and what breaks when the wrong family is used in tests.
---

## Rule

Only these three `lockedRouteFamily` values cause `_isDecisionRoute = true` in `runDeliveryGate`:
- `strategic_decision`
- `personal_decision`
- `decision_ethics_tradeoff`

`career_financial` and all other advisory/general families return `isDecisionRoute = false`.

**Why:** `resolveCanonicalRouteAuthority` (phase-classification.ts) checks membership in `_KNOWN_DECISION_LOCKED_FAMILIES` and then falls back to `family.includes("decision")`. `career_financial` passes neither check.

**How to apply:** Any unit test that needs to exercise the decision-route enforcement branch inside `runDeliveryGate` (null-PDO check, field check, ADES leak check, ethics refusal check) must use one of the three families above. Using `career_financial` silently bypasses the entire decision-route block and lets the gate pass via the non-decision advisory path, making "should fail" assertions false-pass.
