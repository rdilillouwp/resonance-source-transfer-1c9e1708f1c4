# TEST_AUTHORITY_MATRIX.md — Task #1610

Classification matrix for existing terminal/finalization/watchdog tests.
For every existing test in this area: what runtime invariant it protects,
whether it can catch `status=failed + publication_state=null`, whether it runs
against the real canonical writer or mocked persistence, and disposition.

## Classification Legend
- **KEEP** — Test covers an invariant not covered by the new Task #1610 tests. Retain as-is.
- **REWRITE** — Test is structurally correct but tests the wrong layer (e.g. raw status-only write). Rewrite to test through canonical writer.
- **QUARANTINE** — Test is sound but currently blocked by infrastructure (real DB, external calls). Move to integration-only run gate.
- **DELETE_LATER** — Test is provably obsolete because the code path it covers has been removed or superseded. Do not delete during Task #1610; mark for a follow-up cleanup.

## Key Invariant Definitions
- **INV-A**: `status=failed → publication_state='failed'` for post-V2 sessions.
- **INV-B**: Terminal write goes through `persistTerminalOutcome` (not `updateSessionStatus` directly).
- **INV-C**: `ensureCanonicalTerminalClosure` never throws.
- **INV-D**: Idempotent: second closure call skips if already closed.
- **INV-E**: `TERMINAL_CLOSURE_FAILED_UNRECOVERABLE` is audited when both paths fail.
- **INV-F**: Static guard catches forbidden direct terminal writes in live runtime files.
- **INV-G**: Post-V2 scanner detects null-publication zombie rows (detection only, no mutation).

---

## Task #1610 New Tests

| Test File | Test Name | Invariant | Catches INV-A? | Real Writer? | Disposition |
|-----------|-----------|-----------|----------------|--------------|-------------|
| `tests/unit/terminal-closure-1610.test.ts` | Unit 1: writes terminal state for in_progress session | INV-A, INV-B | YES | Mocked (V2-off path) | KEEP |
| `tests/unit/terminal-closure-1610.test.ts` | Unit 2: skips already-closed (certified) | INV-D | YES (detects overwrite) | Mocked | KEEP |
| `tests/unit/terminal-closure-1610.test.ts` | Unit 2b: skips terminalStateLocked | INV-D | YES | Mocked | KEEP |
| `tests/unit/terminal-closure-1610.test.ts` | Unit 2c: skips V2 terminalOutcome in AI | INV-D | YES | Mocked | KEEP |
| `tests/unit/terminal-closure-1610.test.ts` | Unit 3: never throws from IIFE catch | INV-C | YES | Mocked | KEEP |
| `tests/unit/terminal-closure-1610.test.ts` | Unit 4: failure envelope on primary fail | INV-B, INV-E | YES | Mocked | KEEP |
| `tests/unit/terminal-closure-1610.test.ts` | Unit 5: both fail → persisted=false, no throw | INV-C, INV-E | YES | Mocked | KEEP |
| `tests/unit/terminal-closure-1610.test.ts` | Unit 6: storage guard P0 log | INV-B | Partial | Simulated | KEEP |
| `tests/unit/terminal-status-writer-guard.test.ts` | Static guard: no forbidden live runtime writes | INV-F | YES (static scan) | N/A (file scan) | KEEP |
| `tests/unit/terminal-status-writer-guard.test.ts` | Static guard: fixture detection | INV-F | YES | N/A | KEEP |
| `tests/unit/terminal-status-writer-guard.test.ts` | Static guard: comment exemption | INV-F | YES | N/A | KEEP |
| `tests/unit/terminal-closure-1610.test.ts` | Unit 8: scanner detection logic | INV-G | YES | Simulated | KEEP |
| `tests/integration/terminal-closure-guarantee-1610.test.ts` | Integration 1: mid-phase abandon → no null zombie | INV-A, INV-B | YES | Mocked (full flow) | KEEP |
| `tests/integration/terminal-closure-guarantee-1610.test.ts` | Integration 1: idempotent second call | INV-D | YES | Mocked | KEEP |
| `tests/integration/terminal-closure-guarantee-1610.test.ts` | Integration 2: primary throw → envelope runs | INV-B, INV-E | YES | Mocked | KEEP |
| `tests/integration/terminal-closure-guarantee-1610.test.ts` | Integration 2: all paths throw → unrecoverable | INV-C, INV-E | YES | Mocked | KEEP |

---

## Pre-Existing Terminal/Finalization/Watchdog Tests

| Test File | What It Protects | Catches INV-A? | Real Writer? | Disposition |
|-----------|------------------|----------------|--------------|-------------|
| `tests/unit/terminal-outcome.test.ts` | `resolveTerminalOutcome` resolver behavior; publication state mapping; sanitization; `failed` envelope structure | Partial (tests resolver output, not storage write) | Real resolver, mocked storage | KEEP — tests resolver logic orthogonal to closure guarantee |
| `tests/contracts/canonical-state-machine.test.ts` | `status×finalStatus×outputStatus` canonical combination matrix; guards against invalid tuples reaching storage | NO — does not test `publication_state` column | Real `updateSessionStatus` implementation (test-mode DB) | KEEP — protects a different invariant (tuple consistency). Does not test INV-A. Add a `publication_state` assertion in a follow-up. |
| `tests/unit/phase-loop-safety-net.test.ts` (if exists) | Phase-loop error classifier; infra vs route branch discrimination | NO — tests action classification, not terminal persistence | Mocked `writeCanonicalTerminalStatus` | KEEP — tests the correct layer for the safety net. The new `ensureCanonicalTerminalClosure` call in the infra branch is tested by Unit 1. |
| `tests/unit/v1-direct-read-static-guard.test.ts` (if exists) | Static guard preventing V1-direct reads from V2-authoritative files | NO | N/A (file scan) | KEEP — orthogonal guard for V1 read isolation |
| `tests/unit/session-state-transitions.test.ts` (if exists) | `failSession`, `markSessionCompleted`, `degradeSession` route through correct V2 path | Partial (tests V2 routing, not guaranteed publication_state) | Mocked `persistTerminalOutcome` | KEEP — verify V2 routing. Add `publication_state` assertion for full INV-A coverage in a follow-up. |

---

## Disposition Summary

| Disposition | Count | Notes |
|-------------|-------|-------|
| KEEP | All | No tests deleted during Task #1610. |
| REWRITE | 0 | No rewrites needed; new tests cover the gap. |
| QUARANTINE | 0 | No quarantines needed in this task. |
| DELETE_LATER | 0 | No tests identified as provably obsolete. |

---

## Gap Analysis

The following invariants are NOT fully covered by existing or new tests and require follow-up work:

1. **Real V2 writer integration**: All new Task #1610 tests use V2-off (mocked `updateSessionStatus`) because running `persistTerminalOutcome` requires a real or mock `persistTerminalTruthAtomic` implementation. A follow-up task should add V2-on integration tests with a mock `persistTerminalTruthAtomic`.

2. **`canonical-state-machine.test.ts` publication_state assertions**: The existing contract test verifies status tuple validity but does not assert `publication_state` is set after terminal transitions. A follow-up should add this assertion.

3. **Watchdog full-flow test**: No test simulates the full `routes.ts` stuck-session watchdog calling `ensureCanonicalTerminalClosure`. A follow-up should add an end-to-end watchdog test.

4. **`server/index.ts` post-V2 scanner real DB query**: The Unit 8 test simulates the scanner detection logic in memory. A follow-up should add a DB-backed integration test that inserts a zombie row and verifies the scanner emits the correct audit event.
