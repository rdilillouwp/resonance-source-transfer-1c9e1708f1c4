---
name: PAR grief session terminal failures — five-fix chain
description: Five-component fix in phase-controller.ts preventing personal_advisory_reflection sessions from terminating as failed/FAILED_RECOVERABLE instead of advisory; covers settlement barrier, PAR-aware required-phase check, provider refusal rerun guard, policy context rerun pass-through, and inner const dedup.
---

# PAR Grief Session Terminal Failures — Five-Fix Chain

## The Rule
Any `personal_advisory_reflection` (PAR) session fix that touches Phase 19/23/24 enforcement must address all five components below, or the session will still terminal-fail.

## Why
Sessions 31497, 31501, 31502 all terminated as `failed/FAILED_RECOVERABLE` instead of `advisory`. Root cause: the semantic enforcement gate treated Phase 19 (a synthesis/packaging phase) as a required enforcement phase for PAR sessions. Structural divergence from prior analytical blocks is *expected* for grief/reflective content — it must NOT be terminal.

## Five Components

### 1. Settlement barrier (race condition guard)
- **What:** `_parSynthSettlementBarriers` Map in phase-controller.ts. A per-session `Promise<void>` is created before the PAR synthesis phase semantic enforcement `try` block. Resolved in its `finally` clause.
- **Where:** `finalizeSession` awaits the barrier before `collectPhasePassedCandidates()` with a 20s guard timeout.
- **Why:** Concurrent synthesis paths (timeout-triggered IIFEs) could collect candidates before Phase 19's `phase_passed` was emitted, causing `synthCandidatePresent=false` and withheld advisory output.
- **Exports:** `clearParSynthSettlementBarrier(sessionId)` — called in finally.

### 2. PAR-aware phaseRequiredForSemantic
- **What:** `isRequiredPhaseForRoute(currentPhase.id, _emptyOutputAuth)` instead of `isRequiredPhase(currentPhase.id)`.
- **Where:** Line ~11605 in phase-controller.ts, before the enforcement verdict gate.
- **Why:** `isRequiredPhase("phase_19")` always returns `true` (static registry). `isRequiredPhaseForRoute("phase_19", PAR_auth)` returns `false` — exempts synthesis phases for PAR sessions. Gate only fires when `enforcementVerdict==="fail" && phaseRequiredForSemantic`.

### 3. Provider refusal guard on semantic rerun output
- **What:** Detect `[REFUSAL]:` prefix and other refusal patterns on `retryResult.output` before running rerun verification.
- **Where:** Phase-controller.ts rerun block.
- **Why:** Rerun producing refusal text would overwrite valid original output. Detection emits `semantic_rerun_provider_refusal` and preserves original.
- **Patterns:** `[REFUSAL]:`, `I'm unable to`, `I can't help/assist/engage/provide/discuss/respond`, `I cannot help/assist/provide/engage`, `unable to comply with this`.

### 4. _parPolicyCtxForRerun passed to rerun semantic verification
- **What:** Hoist `_parPolicyCtxForRerun` before the idempotency if/else block; pass as `policyContext` to the rerun `runInterPhaseSemanticVerification` call.
- **Why:** Without it, the rerun verification had no PAR policy context, so `major_failure → repairable` downgrade (structural packaging exemption) did not apply to retries.

### 5. Inner SYNTHESIS_PHASE_IDS const removed
- **What:** Remove inner `const SYNTHESIS_PHASE_IDS = new Set(["phase_19", "phase_23", "phase_24"])` at line ~11772.
- **Why:** It shadowed the module-level import from phase-classification.ts; divergence risk if canonical set changed. Now uses imported constant directly.

## Audit Events Added
| Event | Trigger |
|---|---|
| `par_optional_synthesis_phase_detected` | Settlement barrier creation |
| `semantic_rerun_provider_refusal` | Refusal text on rerun output |
| `phase_19_semantic_failure_degraded_not_terminal` | Gate skip for optional PAR synthesis phase |
| `par_settlement_barrier_timeout` | Barrier not resolved in 20s |

## Test Coverage
`tests/unit/par-synthesis-phase-settlement.test.ts` — 31 tests covering all five components.

**How to apply:** Any future PAR session that fails as `FAILED_RECOVERABLE` on Phase 19/23/24 — check these five components in order. The most common miss is #2 (required-phase flag) because `isRequiredPhase` looks correct but is not route-aware.
