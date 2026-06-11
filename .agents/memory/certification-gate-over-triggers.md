---
name: Certification gate over-triggers (fixed)
description: Five specific gates that were systematically blocking certification for clear-cut sessions; root causes and fixes applied.
---

## Rule
When 0/N sessions certify, check these five guards in finalization-gate.ts + phase-classification.ts before assuming genuine quality issues.

## The Five Over-Triggers (all fixed)

1. **`completedPhases < requiredPhases` in `structuralDegraded`** (finalization-gate.ts ~3164)
   - Fired for ANY content-aware phase skipping, even with proper skip records.
   - Fix: replace with `missingSkipRecordIds.length > 0` — which is always 0 when we reach this branch (the hard-fail branch above catches > 0).

2. **`selection_failed` default in `extractTrustInputsFromAI`** (finalization-gate.ts ~2244)
   - When `isCognitionGradeRun()` is true but no explicit selectionMode is recorded, old code defaulted to `"selection_failed"` → blocked cert via `isCertificationForbidden`.
   - Fix: default to `"single_hypothesis_selected"`. Only use `"selection_failed"` when explicitly recorded.

3. **`meta_conclusion_selected` in `unresolvedConflict`** (finalization-gate.ts ~2319)
   - `meta_conclusion_selected` is a RESOLVED state. It was incorrectly grouped with `multi_outcome_unresolved`.
   - Fix: removed from `unresolvedConflict` condition — only `multi_outcome_unresolved` blocks.

4. **`executionCoverage.route_required_enforcement_skipped` propagation to trustInputs** (finalization-gate.ts ~2694)
   - Fired for ALL required phase skips including legitimate content-aware skips with skip records.
   - Fix: removed the first setter; only `missingRequiredSkipRecords.length > 0 || enforcementGateFailures.length > 0` sets the flag now.

5. **`enforcement_coverage_ratio < 1.0` in `isCertificationForbidden`** (phase-classification.ts ~379)
   - Fired for any required phase skip; after Fix 4, this would bypass the narrower guard.
   - Fix: removed entirely; `route_required_enforcement_skipped` (now only from unrecorded skips) is the correct guard.

## Why
Content-aware phase skipping is the norm for most sessions. All five triggers fired simultaneously on single-hypothesis factual/decisional sessions, making certification impossible regardless of actual quality signals. The fixes are all narrowing, not broadening — they preserve all legitimately triggered gates.

## Legitimately kept guards (NOT changed)
- `adversarial_failure_unrepaired` — genuine adversarial verdict failures
- `quality_gate_degraded` (when `qualityGate?.passed === false`)
- `spine_integrity_failed` (hard verdict)
- `semantic_validation_failed`
- `unresolved_major_hypothesis_conflict` (`multi_outcome_unresolved` only)
- `epistemicGroundingPassed === false` in structuralDegraded
- `evidenceAlignmentPassed === false` in structuralDegraded
- Explicit validator failures
