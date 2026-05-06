# Publication State Invariants
**Series:** 1325 — Attachment & Publication Integrity  
**Document:** 1325A-3 of 5  
**Status:** Specification — No production code modified  
**Date:** 2026-05-06

---

## 1. Purpose

This document is the authoritative definition of the four publication states (`certified`, `advisory`, `withheld`, `failed`). It defines what conditions are required for each state, what constitutes "substantive output," and when each state transition is legal. It also defines the hard invariant against body/state contradictions.

This document covers the normative intent behind the implementation in `persist-terminal-outcome.ts` and `finalization-gate.ts`. Downstream tasks must not violate any invariant defined here.

---

## 2. Publication State Definitions

### 2.1 `certified`

**Formal definition:** A session is `certified` if and only if:
1. The synthesized output is **substantive** (see §3 for definition), AND
2. All required validators passed (no validator returned a hardlock or failure), AND
3. The body is not a canned envelope (not `isCannedNoUsableAnswerEnvelope()` → true), AND
4. A non-empty, valid `publicationReasonCode` of type `CERTIFIED` is present.

**Invariants:**
- `INV-CERT-1`: `publicationState = 'certified'` MUST NOT be persisted when `synthesizedOutput` is null, empty, or whitespace-only.
- `INV-CERT-2`: `publicationState = 'certified'` MUST NOT be persisted when the body matches the canonical "no usable answer" canned envelope.
- `INV-CERT-3`: `publicationState = 'certified'` MUST NOT be persisted when any required validator reported a failure.
- `INV-CERT-4`: Sessions with `publicationState = 'certified'` MUST have `sessions.status = 'completed'`.

**Error codes (thrown by `assertValidPublicationOutcome`):**
- `CERTIFIED_WITH_EMPTY_BODY` — body is null/empty/whitespace.
- `CANNED_ENVELOPE_AS_CERTIFIED` — body matches the canned envelope.

---

### 2.2 `advisory`

**Formal definition:** A session is `advisory` if and only if:
1. The synthesized output is **substantive** (see §3), AND
2. At least one degradation reason was logged (`advisoryCauses` is non-empty), AND
3. The body is not a canned envelope, AND
4. A non-empty, valid `publicationReasonCode` of the `ADVISORY_*` family is present.

An `advisory` session means the system produced a usable answer but cannot certify it due to a documented degradation (e.g., a validator failure was logged, a phase was skipped, or the answer was recovered from a non-synthesis source).

**Invariants:**
- `INV-ADV-1`: `publicationState = 'advisory'` MUST NOT be persisted when `synthesizedOutput` is null, empty, or whitespace-only.
- `INV-ADV-2`: `publicationState = 'advisory'` MUST NOT be persisted when `advisoryCauses` is empty or contains only whitespace entries.
- `INV-ADV-3`: `publicationState = 'advisory'` MUST NOT be persisted when the body matches the canonical "no usable answer" canned envelope.
- `INV-ADV-4`: Sessions with `publicationState = 'advisory'` MUST have `sessions.status = 'completed_with_errors'`.

**Error codes (thrown by `assertValidPublicationOutcome`):**
- `ADVISORY_WITHOUT_CAUSE` — `advisoryCauses` has no non-empty entry.
- `ADVISORY_WITH_EMPTY_BODY` — body is null/empty/whitespace.
- `CANNED_ENVELOPE_AS_ADVISORY` — body matches the canned envelope.

---

### 2.3 `withheld`

**Formal definition:** A session is `withheld` if and only if:
1. The synthesized output is null, empty, OR the output is safety-blocked, AND
2. A specific, non-placeholder withheld cause is documented (`withheldCauses` contains at least one non-empty, non-`withheld_unspecified` entry), AND
3. A non-empty, valid `publicationReasonCode` of type `WITHHELD_*` is present.

A `withheld` session means the system ran but produced nothing that can be safely published to the user.

**Invariants:**
- `INV-WITH-1`: `publicationState = 'withheld'` MUST NOT be persisted when `withheldCauses` is empty or contains only `withheld_unspecified` placeholder values.
- `INV-WITH-2`: `publicationState = 'withheld'` MUST have `withholdReason` populated (derived from `withheldCauses[0]`).
- `INV-WITH-3`: Sessions with `publicationState = 'withheld'` MUST have `sessions.status = 'knowledge_gap'`.
- `INV-WITH-4`: `withheld` MUST NOT be used when a substantive output exists (even if the output failed a validator). Use `advisory` or `failed` instead.

**Error codes (thrown by `assertValidPublicationOutcome`):**
- `WITHHELD_WITHOUT_CAUSE` — `withheldCauses` has no non-empty entry.
- `WITHHELD_UNSPECIFIED_CAUSE` — `withheldCauses[0]` equals the forbidden placeholder `withheld_unspecified`.

---

### 2.4 `failed`

**Formal definition:** A session is `failed` if and only if:
1. The synthesized output is null or empty AND no recovery path produced a usable answer, OR a runtime error occurred before any usable answer was produced, AND
2. At least one of `failureCause` or `publicationReasonCode` is non-empty (OR-semantics).

A `failed` session means the system encountered a non-recoverable error and produced nothing.

**Invariants:**
- `INV-FAIL-1`: `publicationState = 'failed'` MUST have at least one of `failureCause` or `publicationReasonCode` populated.
- `INV-FAIL-2`: Sessions with `publicationState = 'failed'` MUST have `sessions.status = 'failed'`.
- `INV-FAIL-3`: `failed` is NOT the same as `withheld`. `failed` implies the system broke; `withheld` implies the system ran but chose not to publish.

**Error codes (thrown by `assertValidPublicationOutcome`):**
- `FAILED_WITHOUT_REASON` — both `failureCause` and `publicationReasonCode` are empty.

---

## 3. Definition of "Substantive Output"

**Substantive output** is a string that satisfies ALL of the following conditions:

1. **Not null or undefined.**
2. **Not empty** — `.trim().length > 0`.
3. **Minimum length** — at least **300 characters** after sanitization (applying `sanitizePublicOutput`).
4. **Not a canned envelope** — `isCannedNoUsableAnswerEnvelope()` returns false.
5. **No forbidden BLOCK_* markers** — `containsBlockMarkers()` returns false after sanitization (by definition, since sanitization strips them; this invariant applies to the sanitized form).

A string of 299 characters after sanitization is NOT substantive. A string of 300+ characters that matches the canned envelope is NOT substantive. Both conditions must hold simultaneously.

**Rationale for 300-character threshold:** This mirrors the existing substantiveness check at `finalization-gate.ts` (lines ~298-304) and `isSubstantivePublicationOutput()` in `publication-state.ts`. It prevents empty advisory labels from being rendered (e.g., a 150-character fragment that passes a validator but contains no useful content).

---

## 4. When Fallback Advisory Is Permitted

Fallback advisory (`advisory_recovery`) is permitted in exactly the following cases:

| Trigger | Condition | Advisory Cause Token |
|---|---|---|
| Synthesis candidate contract failure | Synth body was substantive (≥ 300 chars) but failed structural validation | `substantive_synth_contract_failure_routed` |
| Synthesis validation hard-gate failure | Generic gate trip: `FAILED_PHASE_GATE` or `FAILED_INTEGRITY_GATE` | `synthesis_validation_failure_routed` |
| Standard output salvage (Bug-B) | No synth; `standardOutput` ≥ 300 chars; session previously marked `failed` by runtime error | `standard_output_salvaged` |
| PublicDecisionOutput salvage (Bug-I) | ADES ran to completion; `publicDecisionOutput` ≥ 300 chars; no synth | `public_decision_output_salvaged` |

Fallback advisory is NOT permitted when:
- The body that would be published is the canonical canned envelope.
- The `withheldCauses` indicates safety blocking (safety-blocked outputs must be `withheld`, not `advisory`).
- The synthesized output is shorter than 300 characters.

---

## 5. When Hard Failure Is Legal

A session MAY be finalized as `failed` when:
- A runtime exception occurs before any phase completes and no `standardOutput` is available.
- The session is hardlocked before any usable content is produced.
- The orchestration timeout fires and no recovery path produces ≥ 300-character output.

A session MUST NOT be finalized as `failed` when:
- `standardOutput` ≥ 300 chars is available (salvage path applies; see §4 Bug-B).
- `publicDecisionOutput` ≥ 300 chars is available (salvage path applies; see §4 Bug-I).
- Any synthesized output ≥ 300 chars exists, regardless of validator failures (advisor path applies).

---

## 6. When Withholding Is Legal

A session MAY be finalized as `withheld` when:
- The synthesized output is null or empty AND no salvage path produces substantive content.
- The output is safety-blocked (ethics gate or domain hard-exclusion fires).
- The delivery gate explicitly issues `hard_withhold` with no substantive content on any channel.

A session MUST NOT be finalized as `withheld` when:
- Any content channel (synth, standard, publicDecisionOutput) has ≥ 300-character substantive content. That situation requires `advisory` or `certified`, not `withheld`.

---

## 7. Body/State Contradiction Invariant

**INV-BSC-1 (Hard Invariant — no exceptions):** No session row may be persisted to the database in a state where the `publicationState` and the stored body are contradictory.

Contradictory triples include:
- `publicationState = 'advisory'` with null or empty `synthesizedOutput` (or the canned envelope as body).
- `publicationState = 'certified'` with null or empty `synthesizedOutput` (or the canned envelope as body).
- `publicationState = 'withheld'` with a non-null, substantive `synthesizedOutput` stored.
- `publicationState = 'advisory'` with no `advisoryCauses` entry.
- `publicationState = 'withheld'` with no `withheldCauses` entry.

Enforcement point: `assertValidPublicationOutcome()` in `persist-terminal-outcome.ts` throws synchronously on any contradiction before the database write is attempted. This function runs after sanitization and before `enforcePipelineInvariants`.

**Consequence of violation:** The entire `persistTerminalTruthAtomic` transaction rolls back. The session remains in its pre-finalization state. The error is logged as a hard failure with the specific error code.

---

## 8. State Machine Summary

```
                  ┌───────────────────────────────────────────────────┐
                  │                  Session Finalized                 │
                  └───────────┬─────────────┬───────────┬─────────────┘
                              │             │           │
                   substantive           null/        runtime
                    output +            empty         error or
                  validators            output        hardlock
                    all pass                          (no content)
                              │             │           │
                           ┌──▼──┐       ┌──▼──┐    ┌──▼──┐
                           │cert-│  deg- │with-│    │fail-│
                           │ified│  raded│ held│    │ ed  │
                           └─────┘       └─────┘    └─────┘
                                │
                          substantive +
                          documented
                          degradation
                                │
                           ┌────▼────┐
                           │advisory │
                           └─────────┘
```

---

## 9. Edge-Case Handling Table

| Edge Case | Expected Behavior | Relevant Invariant |
|---|---|---|
| Session has no synthesized output but has substantive `standardOutput` (≥ 300 chars) | Salvage path promotes to `advisory` (Bug-B/C); `advisoryCauses` populated; NOT `withheld` or `failed` | `INV-WITH-4`, §5 |
| Session has both synthesized output (< 300 chars) and standard output (≥ 300 chars) | Use `standardOutput` as the evaluated body; if gate passes → `advisory`; if gate fails → `withheld` | §3 (substantive definition) |
| Session output is exactly 300 characters after sanitization | Substantive — qualifies for `certified` or `advisory` if other conditions met | §3 |
| Session output is exactly 299 characters after sanitization | NOT substantive — qualifies only for `withheld` or `failed` | §3 |
| Sanitization strips a body from 310 chars to 0 chars (entire body was BLOCK_* markers) | Sanitized body is empty → NOT substantive → `withheld` or `failed`; canned envelope body MUST NOT be labeled `advisory` | `INV-ADV-1`, `INV-BSC-1` |
| Session reaches `advisory` via `advisory_recovery` path | `advisoryCauses` MUST contain a non-empty, non-placeholder cause (derived by `_deriveAdvisoryRecoveryCause`) | `INV-ADV-2`, §4 |
| Session is hardlocked with a substantive body already produced | Hardlock overrides publication; state = `failed`; body is discarded | §5 (hard failure legality) |
| Two validators disagree on whether the session passed | ANY validator failure blocks `certified`; session is `advisory` if body is substantive + failure reason logged, else `withheld` | `INV-CERT-3` |
| `publicDecisionOutput` is substantive but `synthesizedOutput` is null | ADES salvage path (Bug-I); `publicDecisionOutput` evaluated by resolver; if gate passes → `advisory` | §4, `INV-WITH-4` |
| Session finalization called twice (race condition) | Second call detects `terminalStateLocked = true`; defers to existing locked state; NO second write | `INV-BSC-1`, write-once lock in `persist-terminal-outcome.ts` |

---

## 10. Test Strategy

### 10.1 Unit Tests (for 1325E)

- Verify `assertValidPublicationOutcome` throws each of the 8 named error codes for the corresponding contradiction scenario (mirroring `REGRESSION_LOCK_MATRIX.md PSC-BODY-01` scenarios S1-S8).
- Verify `sanitizePublicOutput` is called on every user-facing string field before `assertValidPublicationOutcome` runs.
- Verify the status column mapping table (§11) is correctly implemented by `publicationStateToSessionStatus()` — note §11 is "Status Column Mapping".
- Verify `isCannedNoUsableAnswerEnvelope()` correctly identifies the canonical canned body.

### 10.2 Integration Tests

- Session where all validators pass + substantive synth: verifies `certified` state and `sessions.status = 'completed'`.
- Session where one validator fails + substantive synth: verifies `advisory` state with non-empty `advisoryCauses`.
- Session with no substantive output on any channel: verifies `withheld` state with non-empty `withheldCauses` (not `withheld_unspecified`).
- Session with runtime error before any content: verifies `failed` state with populated `failureCause` or `publicationReasonCode`.
- Session where body exactly 300 chars: verifies accepted as substantive.
- Session where body exactly 299 chars: verifies treated as non-substantive → `withheld`.

### 10.3 Regression Fixtures

See `REGRESSION_LOCK_MATRIX.md` for fixtures `PSC-BODY-01` (8 contradiction scenarios), `CANNED-ADV-01`, `BUG-B-P11-01`, `BUG-C-P12-01`, `SANITIZE-BYPASS-01`, and `BLOCK-LEAK-01`.

---

## 11. Status Column Mapping

| `publicationState` | `sessions.status` | `finalStatus` | `outputStatus` |
|---|---|---|---|
| `certified` | `completed` | `certified` | `delivered` |
| `advisory` | `completed_with_errors` | `degraded` | `degraded` |
| `withheld` | `knowledge_gap` | `knowledge_gap` | `withheld` |
| `failed` | `failed` | `failed` | `failed` |

This mapping is normative for `publicationStateToSessionStatus()` in `persist-terminal-outcome.ts`.

---

## 12. Rollout Strategy

This document governs task 1325E (Publication State Enforcement). Rollout is gated behind 1325D being merged and production-verified.

### 12.1 Rollout Phases for 1325E

| Phase | Action | Verification |
|---|---|---|
| Phase 1 | Deploy enforcement as a **dry-run logger only** — `assertValidPublicationOutcome` logs violations but does NOT throw | Observe violation rate in audit logs for 48 hours; target: 0 violations on healthy sessions |
| Phase 2 | Enable throw mode in **development and staging only** via feature flag `PUBLICATION_INVARIANT_STRICT` | Verify existing test suite passes; no new failures |
| Phase 3 | Enable throw mode in **production** | Monitor `certified` / `advisory` / `withheld` / `failed` distribution for 24 hours |
| Phase 4 | Remove dry-run logger; strict mode is the permanent default | Confirm invariant violation rate is zero |

### 12.2 Monitoring Metrics During Rollout

- `certified` session rate (target: no regression vs. pre-1325E baseline).
- `advisory` session rate (target: no regression).
- `publication_invariant_violation` audit log count (target: 0 after dry-run phase clears any issues).
- `persistTerminalTruthAtomic` transaction rollback rate (target: 0 unexpected rollbacks).

---

## 13. Rollback Criteria

Roll back 1325E (disable strict enforcement, revert to dry-run logging) if:

- `certified` rate drops by > 10% relative within 48 hours of enabling strict mode, with no change in input distribution.
- `publication_invariant_violation` events fire on sessions that previously completed cleanly (indicates a regression in upstream state computation, not a contradiction).
- Any `advisory` session renders with an empty body in the public UI (indicates the enforcement gate let through a contradictory state).
- The `persistTerminalTruthAtomic` transaction rollback rate exceeds 0.5% of finalization attempts.

**Rollback action:** Set `PUBLICATION_INVARIANT_STRICT = false` via feature flag. This reverts to dry-run logging. The publication-state columns retain their existing values; no data migration is required.

**Recovery path:** Identify the specific invariant violation category from the dry-run logs. Fix the upstream resolver or gate that is producing the contradictory state before re-enabling strict mode.

---

## 14. Internal Consistency

- The substantive-output definition in §3 (300 chars) is consistent with the salvage thresholds in `finalization-gate.ts` lines ~298-304.
- The invariant codes in §2 match the throw messages in `assertValidPublicationOutcome()`.
- The fallback advisory causes in §4 map to `_deriveAdvisoryRecoveryCause()` in `finalization-gate.ts`.
- The contradiction invariant in §7 is enforced by `REGRESSION_LOCK_MATRIX.md` fixture `PSC-BODY-01`.
- The rollout phases in §12 depend on 1325D being merged first (see `ARCHITECTURE_HARDENING_PLAN.md §4`).
- The rollback trigger thresholds in §13 are consistent with the monitoring criteria in `ARCHITECTURE_HARDENING_PLAN.md §5.3`.
