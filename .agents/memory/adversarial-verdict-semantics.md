---
name: Adversarial verdict PASS/CONDITIONAL/FAIL semantics
description: Root cause and fix for universal session degradation caused by wrong verdict semantics in determineAdversarialVerdict
---

## Rule
`scenario_failure=true` alone must yield verdict `"conditional"`, not `"fail"`. Only structural invalidity (contradiction, inferior_explanation) or a truly critical unsupported assumption (zero supporting evidence) yields `"fail"`.

## Why
The finalization gate (`extractTrustInputsFromAI`) computes `hasAdversarialFailure` by checking `hypotheses.some(h => h.adversarial_result?.verdict === "fail")`. When all hypotheses had `scenario_failure=true`, the old code returned `"fail"` for all of them, causing:
- `hasAdversarialFailure = true` → `adversarial_failure_unrepaired = true` → certification blocked
- `selection_mode = "selection_failed"` → `insufficientEvidence = true` → further blocked
- Universal `completed_with_errors` / `degraded` output before any phase ran

## Fix (v2 semantics in deterministic-cognition.ts)
- `"fail"`: contradiction OR inferior_explanation OR (unsupported_assumption AND zero supporting_evidence)
- `"conditional"`: scenario_failure OR (unsupported_assumption AND some supporting evidence)
- `"pass"`: no flags

## New selection mode: best_available_conditional
When all hypotheses are "conditional" (no "pass" hypotheses exist), `runDeterministicSelection` selects the top-scoring one with `selection_mode = "best_available_conditional"`, `forced_multi_outcome = false`. This:
- Sets `output_status = "advisory"` (not degraded)
- Caps confidence at "medium" ceiling
- Does NOT trigger `adversarial_failure_unrepaired` (no "fail" verdicts)
- Does NOT trigger `insufficientEvidence` (not "selection_failed")

## Downstream invariants
- `hasAdversarialFailure` in finalization-gate is purely based on `verdict === "fail"` — no other signals
- `SelectionMode` "best_available_conditional" added to BOTH `deterministic-cognition.ts` AND `phase-classification.ts` (they are separate type definitions that must be kept in sync)
- `isCriticalAssumption`: deterministic rule — critical iff `supporting_evidence.length === 0`
- `fragilitySignals: string[]` added to `AdversarialResult` for transparency; empty for pass/fail
- "partial" verdict was in the type but never used — replaced by "conditional" throughout

## How to apply
Any time adversarial verdict logic changes: trace the path from `determineAdversarialVerdict` → `AdversarialResult.verdict` → `finalization-gate.extractTrustInputsFromAI.hasAdversarialFailure`. These must stay aligned. Verify with `tests/unit/deterministic-cognition-verdict-semantics.test.ts` (32 tests, all regression-guarded).
