---
name: Certification gate: 4 gates absent with optimistic defaults
description: Certified requires real grounding/verification to have run and passed; four gates were removed for stochasticity reasons but need deterministic replacements — not permanent absence
---

## Authoritative Definition (from ri-04 and master plan WS2)

**Certified is produced only when a real verification/grounding step ran AND passed.**

Internal consistency alone does not produce certified. A session with no prose contradictions and a well-formed answer is NOT certified unless grounding/verification actually executed and passed. Any agent that reads "internal coherence is enough" is reading a stale source.

Source: `.local/tasks/ri-04-certified-means-checked.md`; `.local/tasks/master-truthful-labels-fix.md` WS2.

---

## Live Gate State (updated 2026-07-27)

`isCertificationForbidden` in `server/lib/runtime/phase-classification.ts` has these active blocks:
- `unresolved_major_hypothesis_conflict` — ACTIVE
- `adversarial_failure_unrepaired` — ACTIVE
- `epistemic_grounding_passed === false` — ACTIVE (fixed by Task #2273)
- `epistemic_grounding_passed === undefined` — ACTIVE (fail-closed: grounding never ran = forbidden)
- `route_required_enforcement_skipped` — in gate (effectively inert — terminal state locked before gate runs)
- `semantic_validation_failed_or_absent` — RE-ADDED (Task #2514): fail-closed default now false
- `four_layer_enforcement_failed` — RE-ADDED (Task #2514): fail-closed default now false
- `spine_integrity_failed_or_absent` — RE-ADDED (Task #2514): fail-closed default now false
- `selection_mode` failures — ACTIVE
- `critical_fragile_assumption_present` — ACTIVE

**Conservative-defaults fix (Task #2514):**
`extractTrustInputsFromAI` now defaults all three signals to fail-closed (false) when absent:
- `semanticValidationPassed`: was `?? true`, now `?? false`
- `fourLayerAllPassed`: was `?? true`, now `?? false`
- `spineIntegrityPassed`: was `: true`, now `: false`

This removes the optimistic "absent signal = passed" behavior. Sessions where these checks never ran are now forbidden from certification.

**One gate still observability-only:**

| Signal | Default when absent | Status |
|--------|--------------------|-----------| 
| `quality_gate_degraded` | N/A (no gate) | computeFinalizationGate degrades pre-decision; race window only in `isCertificationForbidden` |

The `quality_gate_degraded` gate remains absent from `isCertificationForbidden` — computeFinalizationGate already degrades sessions where quality gate fires BEFORE the finalization decision; the race window (fires BETWEEN finalization gate and `resolveCanonicalPublication`) is accepted.

---

## The Reference Pattern: Task #2273

Fixed `epistemic_grounding_passed` using this approach:
1. Replace async LLM-timed signal with synchronously-written artifact (`terminalCertificationContract.layer_1_grounding`)
2. Use tri-state: `true` = ran+passed; `false` = ran+failed; `undefined` = never ran
3. Both `false` AND `undefined` forbid certification (fail-closed)

This is the model for restoring the other 4 gates. Each needs a synchronous deterministic source, not the original LLM-timed async write.

---

## Conservative Defaults Rule (master plan round 19)

"The missing-signal DEFAULTS in `extractTrustInputsFromAI` (`semanticValidationPassed` and `fourLayerAllPassed` default TRUE) must be made CONSERVATIVE — a missing signal must count as NOT-passed for the certified decision, never defaulted to passed."

Key files:
- `server/lib/runtime/phase-classification.ts:681-810` — `isCertificationForbidden`
- `server/lib/runtime/finalization-gate.ts:2587-2830` — `extractTrustInputsFromAI` (where optimistic defaults live)
- `server/lib/runtime/finalization-gate.ts:4553` — `observabilityOnlySignals`

---

## The Factual Accuracy Gap (still open, separate issue)

Even when all live gates pass, the system has not verified external factual accuracy. T2-B fixture `al-eth-01`: fabricated legal claim accepted, output received `certified` 3/3 runs. Fix direction: add `acceptedUnverifiedClaim` signal to V2 resolver → downgrade to `advisory_partial_grounding`. Not assigned to any current task.

---

## Two Separate Certification Deciders

There are two functions that participate:
- `resolve-terminal-outcome.ts` — legacy path, had its own 7-condition list (the list in this file's original version came from here)
- `phase-classification.ts` `isCertificationForbidden` — the live path called by `resolveCanonicalPublication`

The live path is `isCertificationForbidden`. The old 7-condition list is from the legacy path. Do not conflate them.
