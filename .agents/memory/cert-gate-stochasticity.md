---
name: Certification gate stochasticity
description: Which trustInputs/coverage signals are stochastic and must NOT gate certification; which are safe to keep
---

# Certification Gate Stochasticity

## Rule
LLM-based quality signals that vary run-to-run for identical inputs must NOT be hard gates in `isCertificationForbidden` or `shouldForceDegraded`. They belong in trustInputs for observability only.

**Why:** Stochastic gates cause advisory/certified splits for identical inputs, failing T2-A (publication_state_consistent). The certification decision must be deterministic for a given input.

## Signals confirmed stochastic (removed from gates)

| Signal | Where removed | Why removed |
|--------|--------------|-------------|
| `executionCoverage.route_required_enforcement_skipped` | `isCertificationForbidden` line 591 | Race condition: coverage computed before skip-record writes; fires for correct runs |
| `!semantic_validation_passed` | Both `isCertificationForbidden` and `shouldForceDegraded` | LLM inter-phase coherence check; threshold ~7-8/10; pass/fail varies for same input |

## Signals with non-deterministic TIMING (may cause stochasticity)

These signals are sometimes written to the AI blob BEFORE `resolveCanonicalPublication` is called (causing advisory) and sometimes AFTER (certified). Not yet removed from gates:

- `!spine_integrity_passed` — cross-phase comparison using LLM; observed: grief-03 run-3 (advisory) vs run-1 (certified)
- `four_layer_enforcement_failed` — set by multiple components at different phases; present in final AI blob of BOTH certified and advisory sessions

**How to identify:** A certified session with `four_layer_enforcement_failed=true` in the final DB AI blob means the signal was set AFTER `resolveCanonicalPublication`. An advisory session with the same signal means it was set BEFORE. This timing inconsistency is the root cause of residual stochasticity.

## Signals safe to keep in gates (deterministic or semi-deterministic)

- `quality_gate_degraded=true` — keeps consistently-advisory fixtures (biz-02, car-02, etc.) advisory; removing it would regress those
- `adversarial_failure_unrepaired` — adversarial checker for specific attack patterns
- `unresolved_major_hypothesis_conflict` — fundamental decision conflict
- `selection_mode=multi_outcome_unresolved` or `selection_failed` — routing decision
- `route_required_enforcement_skipped` (trustInputs axis only, not coverage) — routing enforcement

## Safety check before removing a gate
Query 3 runs of the currently-passing advisory fixtures (biz-02, car-02, car-03, grief-01, rel-02). If the signal you want to remove is NOT the SOLE advisory trigger for all 3 runs (i.e., `quality_gate_degraded=true` or another gate still fires), removal is safe.

## T2-A scored JSON field
The consistency field is `publication_state_consistent` (not `consistent`).
