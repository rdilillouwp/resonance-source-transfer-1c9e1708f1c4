---
name: Certification gate: conservative-defaults fix applied
description: sem_val/four_layer/spine_integrity re-added with fail-closed defaults (absent signal = not-certified); quality_gate_degraded still absent (race window accepted)
---

## Authoritative Definition (from ri-04 and master plan WS2)

**Certified is produced only when a real verification/grounding step ran AND passed.**

Internal consistency alone does not produce certified. A session with no prose contradictions and a well-formed answer is NOT certified unless grounding/verification actually executed and passed.

Source: `.local/tasks/ri-04-certified-means-checked.md`; `.local/tasks/master-truthful-labels-fix.md` WS2.

---

## Live Gate State (updated 2026-07-27)

`isCertificationForbidden` in `server/lib/runtime/phase-classification.ts` has these active blocks:
- `unresolved_major_hypothesis_conflict` — ACTIVE
- `adversarial_failure_unrepaired` — ACTIVE
- `epistemic_grounding_passed === false` — ACTIVE (fixed by Task #2273)
- `epistemic_grounding_passed === undefined` — ACTIVE (fail-closed: grounding never ran = forbidden)
- `route_required_enforcement_skipped` — in gate (effectively inert — terminal state locked before gate runs)
- `semantic_validation_failed_or_absent` — ACTIVE (Task #2514): fail-closed default; absent = not-passed
- `four_layer_enforcement_failed` — ACTIVE (Task #2514): fail-closed default; absent = not-passed
- `spine_integrity_failed_or_absent` — ACTIVE (Task #2514): fail-closed default; absent = not-passed
- `selection_mode` failures — ACTIVE
- `critical_fragile_assumption_present` — ACTIVE

**One gate still observability-only:**

| Signal | Default when absent | Status |
|--------|--------------------|-----------| 
| `quality_gate_degraded` | N/A (no gate) | computeFinalizationGate degrades pre-decision; race window only in `isCertificationForbidden` |

The `quality_gate_degraded` gate remains absent from `isCertificationForbidden` — computeFinalizationGate already degrades sessions where quality gate fires BEFORE the finalization decision; the race window (fires BETWEEN finalization gate and `resolveCanonicalPublication`) is accepted. `observabilityOnlySignals` in the finalization-gate audit log reflects this: `["quality_gate_degraded"]`.

---

## Conservative-Defaults Fix (Task #2514)

`extractTrustInputsFromAI` (finalization-gate.ts) defaults all three signals to fail-closed (false) when absent:
- `semanticValidationPassed`: was `?? true`, now `?? false` — reads `cognitiveTrustAssessment.semanticValidation`
- `fourLayerAllPassed`: was `?? true`, now `?? false` — reads `cognitiveTrustAssessment.fourLayerEnforcement.allLayersPassed`
- `spineIntegrityPassed`: was `: true`, now `: false` — reads `spineIntegrity` / `spineIntegrityHistory`

Sessions where these checks never ran are forbidden from certification.

**G2/P2 test update (Task #2514):** The regression-pin test block that asserted these three signals were "observability-only" was updated — they are now in FORBIDDING_FLIPS. A new set of `it.each` cases verifies they block certification but do NOT trigger `shouldForceDegraded` (they prevent initial certification, not demote an already-granted certificate).

---

## The Reference Pattern: Task #2273

Fixed `epistemic_grounding_passed` using this approach:
1. Replace async LLM-timed signal with synchronously-written artifact (`terminalCertificationContract.layer_1_grounding`)
2. Use tri-state: `true` = ran+passed; `false` = ran+failed; `undefined` = never ran
3. Both `false` AND `undefined` forbid certification (fail-closed)

Task #2514 applied the same fail-closed pattern to sem_val, four_layer, and spine_integrity — but sourcing from the `cognitiveTrustAssessment` JSONB blob written during execution rather than adding new persisted contracts.

---

## Two Separate Certification Deciders

- `resolve-terminal-outcome.ts` — legacy path, had its own 7-condition list
- `phase-classification.ts` `isCertificationForbidden` — the live path called by `resolveCanonicalPublication`

The live path is `isCertificationForbidden`. Do not conflate them.

---

## The Factual Accuracy Gap (still open, separate issue)

Even when all live gates pass, the system has not verified external factual accuracy. T2-B fixture `al-eth-01`: fabricated legal claim accepted, output received `certified` 3/3 runs. Fix direction: add `acceptedUnverifiedClaim` signal to V2 resolver → downgrade to `advisory_partial_grounding`. Not assigned to any current task.
