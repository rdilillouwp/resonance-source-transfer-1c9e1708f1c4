---
name: Publication authority 8-fix remediation
description: All 8 production-blocker fixes for publication_state authority defects — what was changed and the durable rules.
---

# Publication Authority 8-Fix Remediation

## Rules that must hold after this remediation

**Fix 1 — V2 coherence must call assertCoherenceInvariant**
`persist-terminal-outcome.ts` is the sole V2 write chokepoint. It now calls `assertCoherenceInvariant` (from `shared/coherence-contract`) for certified/advisory/withheld outcomes after `deriveReasonColumns`, before any DB write. "failed" outcomes are excluded — they go through `assertValidPublicationOutcome` instead.

**Why:** The V2 path was added without porting the coherence check from `coherence-resolver.ts:finalize()`. Any future V2 write path must be checked against this guard too.

**Fix 2 — publication_state is part of the canonical state machine**
`assertCanonicalPublicationStateTuple(context, opts)` in `shared/session-state-machine.ts` enforces forbidden combos. Any writer that touches `publication_state` MUST call it before writing.

Forbidden: `certified` + status ∈ {failed,running,in_progress,finalizing}; `certified` + final_status ∈ {failed,degraded,in_progress,hardlocked,knowledge_gap}; `certified` + output_status ∈ {failed,withheld,hardlocked}; `certified` + null/empty publicationReasonCode.

**Fix 3 — finalization guard must fail closed**
`finalization-gate.ts` guard read used `.catch(() => null)` — any DB error skipped the entire enforcement body (fail-open). Now the error propagates to the outer catch which overrides `_effectiveFinalStatus` and `_effectiveOutputStatus` to "failed". Never revert this to `.catch(() => null)`.

**Fix 4 — markSessionFailedWithRetry must not preserve certified via COALESCE**
`storage.ts:markSessionFailedWithRetry` changed from `COALESCE(publication_state, 'failed')` to `'failed'`. The WHERE clause (downgrade-protection) already blocks writes for sessions already in successful terminal states. Sessions in non-terminal states that somehow have `certified` must have it cleared when failed.

**Fix 5 — updateSessionPublicationState is a covered write site**
Calls `assertCanonicalPublicationStateTuple` before `db.update()`. Any new write site for `publication_state` must be added to this coverage.

**Fix 6 — attachConstraintId must be deterministic**
`constraint-synthesis-validator.ts:attachConstraintId` uses SHA-256 hash of `[name, source, failureConsequence, category, reversibility, timeSensitivity].join("|")` — no `Date.now()` or `Math.random()`. The constraint ID enters the decision proof HMAC via `decisionStateSnapshot`; non-determinism breaks proof reproducibility.

**Fix 7 — repair script exists**
`scripts/repair-contradictory-publication-states.ts` — idempotent, supports `DRY_RUN=1`. Run after any DB schema changes that touch `publication_state`, `status`, `final_status`, or `output_status`.

**Fix 8 — coverage tests**
`tests/unit/publication-authority-enforcement.test.ts` — 32 tests covering all invariant paths and constraint ID determinism. Must stay green.

## Confirmed pre-fix defects (never reintroduce)
- `certified` + `status=failed` was writable via `markSessionFailedWithRetry` (watchdog path)
- V2 path bypassed `assertCoherenceInvariant` entirely — all V2 terminal sessions were unguarded
- Guard DB failure silently produced null guardSession, skipping all enforcement
- `attachConstraintId` used `Date.now()_Math.random()` → non-reproducible proof traces
