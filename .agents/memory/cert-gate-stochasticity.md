---
name: Certification gate stochasticity
description: Which trustInputs/coverage signals are stochastic and must NOT gate certification with their original LLM-timed sources; removed gates need deterministic replacements, not permanent absence
---

# Certification Gate Stochasticity

## Rule
LLM-based quality signals that vary run-to-run for identical inputs must NOT be hard gates in `isCertificationForbidden` or `shouldForceDegraded` using their original async-written form. Fix = find or create a deterministic synchronous source for the signal, then restore the gate.

**Stochastic → remove LLM-timed signal source and replace with deterministic source.**
**Stochastic → permanently remove the gate** is always wrong.

**Why:** Stochastic gates cause advisory/certified splits for identical inputs, failing T2-A (`publication_state_consistent`). The certification decision must be deterministic for a given input.

---

## Current Gate State (verified 2026-07-07)

### Removed from gates and now observability-only (4 gates absent)

| Signal | Original source (stochastic) | Default when absent | Fix needed |
|--------|------------------------------|---------------------|------------|
| `semantic_validation_passed` | LLM inter-phase coherence check; threshold ~7-8/10; varies for same input | `true` (optimistic) | Find synchronous deterministic source; restore gate with tri-state |
| `four_layer_enforcement_failed` | Set by multiple components at different phases; DB write timing indeterminate | `false` (optimistic) | Find synchronous deterministic source; restore gate with tri-state |
| `quality_gate_degraded` | Post-synthesis LLM quality evaluation; timing relative to resolveCanonicalPublication indeterminate | No gate (observability only) | Same approach |
| `spine_integrity_passed` | Cross-phase LLM comparison; explicitly `observabilityOnlySignals` (finalization-gate.ts:4553) | `true` (optimistic) | Same approach |

### Fixed gate (reference pattern)

| Signal | Fix applied | Source |
|--------|------------|--------|
| `epistemic_grounding_passed` | Task #2273: tri-state from `terminalCertificationContract.layer_1_grounding` (synchronous) | Deterministic, in-process |

---

## The Reference Pattern for Restoring a Removed Gate

Task #2273 (`epistemic_grounding_passed`) is the model:
1. Identify the timing race in the original signal source
2. Replace with a synchronously-written artifact computed before `resolveCanonicalPublication` runs
3. Use tri-state: `true` = ran+passed; `false` = ran+failed; `undefined` = never ran
4. Treat both `false` and `undefined` as gate-firing (fail-closed)
5. Wire the new deterministic signal back into `isCertificationForbidden`

Source: `terminalCertificationContract` in AI blob — computed synchronously, written strictly before gate runs.

---

## Signals Active in Gate (already deterministic)

- `adversarial_failure_unrepaired` — adversarial checker
- `unresolved_major_hypothesis_conflict` — fundamental decision conflict (`multi_outcome_unresolved` only)
- `selection_mode=multi_outcome_unresolved` or `selection_failed` — routing decision
- `critical_fragile_assumption_present` — assumption analysis
- `route_required_enforcement_skipped` (trustInputs axis) — in gate, effectively inert (terminal state locked before gate runs)
- `epistemic_grounding_passed` tri-state — now deterministic (Task #2273)

---

## Safety Check Before Removing Any Gate

Before removing a gate signal from `isCertificationForbidden`:
1. Verify the signal's write timing relative to `resolveCanonicalPublication` (stochastic = timing race exists)
2. Query 3 runs of advisory fixtures (biz-02, car-02, car-03, grief-01, rel-02): is this signal the SOLE advisory trigger?
3. If other gates also fire, removal does not regress those fixtures

---

## Conservative Defaults — Not Optional

The `extractTrustInputsFromAI` function in `finalization-gate.ts` currently defaults absent signals to `true` (optimistic). Master plan round 19 mandates these become conservative: absent signal → counts as NOT-passed. This applies to `semanticValidationPassed`, `fourLayerAllPassed`, and `spineIntegrityPassed` defaults.

---

## T2-A Scored Field

The publication consistency field is `publication_state_consistent` (not `consistent`).
