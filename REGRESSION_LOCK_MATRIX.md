# Regression Lock Matrix
**Series:** 1325 — Attachment & Publication Integrity  
**Document:** 1325A-5 of 5  
**Status:** Specification — No production code modified  
**Date:** 2026-05-06

---

## 1. Purpose

This document is the canonical registry of named regressions that the 1325 hardening series must prevent. Each entry names a regression owner (the bug it locks), defines the exact input signal and expected behavior, and assigns a test ID. Task 1325F (regression lock suite) must implement these fixtures.

---

## 2. Named Regression Owners

The table below maps each bug code (from the internal post-mortem taxonomy) to a human-readable regression name and a named owner module.

| Bug Code | Regression Name | Owner Module / File |
|---|---|---|
| **Bug-A** | BLOCK marker leakage to public output | `shared/sanitize-public-output.ts` |
| **Bug-B** | `failed` state when standard output is salvageable | `server/lib/runtime/finalization-gate.ts` (lines ~230-245) |
| **Bug-C** | `withheld` when standard output passes the integrity gate | `server/lib/runtime/finalization-gate.ts` (lines ~300-304) |
| **Bug-D** | BLOCK_* markers in `std` passed raw to resolver | `server/lib/runtime/finalization-gate.ts` (lines ~249-250) |
| **Bug-F** | `forcedTerminalWithhold` fires despite substantive content | `server/lib/runtime/finalization-gate.ts` (lines ~372-383) |
| **Bug-G** | `withheld` → `advisory` promotion gate never fires | `server/lib/runtime/finalization-gate.ts` (~line 473) |
| **Bug-H** | `advisory_recovery` produces `ADVISORY_WITHOUT_CAUSE` | `server/lib/runtime/finalization-gate.ts` / `persist-terminal-outcome.ts` |
| **Bug-I** | ADES `publicDecisionOutput` not evaluated by resolver | `server/lib/runtime/finalization-gate.ts` (lines ~296-298) |
| **P11** | Runtime-error injection prevents standard-output salvage | `server/lib/runtime/finalization-gate.ts` Bug-B path |
| **P12 / P14** | `withheld` despite substantive `synthesizedOutput` or `std` | `server/lib/runtime/finalization-gate.ts` Bug-C / Bug-F / Bug-G path |

---

## 3. Regression Fixture Definitions

### 3.1 Bug-A: BLOCK Marker Leakage

**Regression ID:** `BLOCK-LEAK-01`  
**Regression name:** BLOCK marker leakage regression  
**Owner:** `Bug-A`, `shared/sanitize-public-output.ts`

**Input signal:**
- A synthesized output string containing one or more `<!-- BLOCK_* -->` markers (e.g., `<!-- BLOCK_EXECUTIVE_BRIEF -->`) embedded in otherwise substantive prose (≥ 300 chars total).

**Expected behavior:**
1. `sanitizePublicOutput(input)` returns the string with all `<!-- BLOCK_* -->` markers removed.
2. `containsBlockMarkers(sanitizedOutput)` returns `false`.
3. The returned string does NOT contain `<!-- `, `BLOCK_`, or `-->` as fragments of any internal token.
4. Whitespace normalization is applied: no double-blank lines introduced by marker removal.
5. The substantive prose is unchanged.

**Expected failure behavior (regression check):**
- If the published body (`finalAnswer` in the AI envelope) contains any `<!-- BLOCK_*` or `<!-- /BLOCK_*` string, the fixture FAILS.
- If `containsBlockMarkers(publishedBody)` returns `true`, the fixture FAILS.

**Test ID reference:** `BLOCK-LEAK-01`  
**Related invariant:** `sanitizePublicOutput` runs before `assertValidPublicationOutcome` and before the DB write (enforced in `persistTerminalOutcome`).

---

### 3.2 Canned Advisory Envelope Regression

**Regression ID:** `CANNED-ADV-01`  
**Regression name:** Canned advisory envelope regression  
**Owner:** `Bug-H`, `persist-terminal-outcome.ts` (`assertValidPublicationOutcome`)

**Input signal:**
- A session where the resolver produces `publicationState = 'advisory'` but the body equals the canonical canned "no usable answer" envelope text (matched by `isCannedNoUsableAnswerEnvelope(body)`).

**Expected behavior:**
1. `assertValidPublicationOutcome` throws with error code `CANNED_ENVELOPE_AS_ADVISORY`.
2. The `persistTerminalTruthAtomic` transaction rolls back.
3. The session is NOT finalized with `publicationState = 'advisory'` and a canned body.
4. The error is logged as an audit event with `action = 'publication_invariant_violation'` and `details.code = 'CANNED_ENVELOPE_AS_ADVISORY'`.

**Expected failure behavior (regression check):**
- If the DB row for the test session shows `publication_state = 'advisory'` AND the stored body matches the canned envelope, the fixture FAILS.
- If no error was thrown during the persistence attempt, the fixture FAILS.

**Test ID reference:** `CANNED-ADV-01`  
**Related invariant:** `INV-ADV-3` from `PUBLICATION_STATE_INVARIANTS.md §2.2`.

---

### 3.3 Sanitize Bypass Regression

**Regression ID:** `SANITIZE-BYPASS-01`  
**Regression name:** Sanitize bypass regression  
**Owner:** `Bug-A` (secondary), `persist-terminal-outcome.ts`

**Input signal:**
- A hand-crafted `TerminalOutcome` object where `finalAnswer` contains `<!-- BLOCK_EXECUTIVE_BRIEF -->` followed by substantive prose, passed directly to `persistTerminalOutcome`.

**Expected behavior:**
1. `persistTerminalOutcome` calls `sanitizePublicOutput` on `finalAnswer` before any other processing.
2. The sanitized `finalAnswer` stored in `adaptiveIntelligence.publicResponse.finalAnswer` does NOT contain `<!-- BLOCK_*`.
3. The sanitized value is byte-identical to what `sanitizePublicOutput` would return independently.
4. The V1 mirror field `finalPublicAnswer` in the AI envelope is also sanitized.

**Expected failure behavior (regression check):**
- If `adaptiveIntelligence.publicResponse.finalAnswer` in the DB contains `<!-- BLOCK_` after the persist call, the fixture FAILS.
- If the V1 mirror `finalPublicAnswer` differs from `sanitizePublicOutput(originalFinalAnswer)`, the fixture FAILS.

**Test ID reference:** `SANITIZE-BYPASS-01`  
**Related invariant:** `persistTerminalOutcome` sanitizes all user-facing strings (master spec Part 10 §11).

---

### 3.4 Attachment Truncation Regression

**Regression ID:** `ATT-TRUNC-01`  
**Regression name:** Attachment truncation regression  
**Owner:** `ATTACHMENT_PIPELINE_SPEC.md §7.1` (`ATTACHMENT_TRUNCATION` event)

**Input signal:**
- A text file whose extracted content, when chunked at 2,000 tokens/chunk with 200-token overlap, produces more than 500 chunks (i.e., extracted text > ~2,000,000 characters).
- For test purposes, a synthetic string of 2,100 chunks-worth of content (approximately 16,800,000 characters) may be used.

**Expected behavior:**
1. Exactly 500 chunks are stored in the chunk store.
2. `attachment_records.chunk_count = 500`.
3. An `audit_logs` row with `action = 'attachment_truncation'` exists for the session.
4. `details.chunksStored = 500` and `details.chunksWouldHaveBeenRequired > 500`.
5. No content beyond chunk index 499 is stored.
6. The `ATTACHMENT_TRUNCATION` event is present BEFORE the phase execution audit rows (it fires during ingestion, not during retrieval).

**Expected failure behavior (regression check):**
- If more than 500 chunks are stored, the fixture FAILS (no overflow enforcement).
- If fewer than 500 chunks are stored for a >500-chunk document, the fixture FAILS (premature truncation).
- If no `attachment_truncation` audit row exists, the fixture FAILS (silent truncation).

**Test ID reference:** `ATT-TRUNC-01`  
**Related invariant:** `ATTACHMENT_PIPELINE_SPEC.md §3.1` (store all, never discard silently).

---

### 3.5 Publication State / Body Contradiction Regression

**Regression ID:** `PSC-BODY-01`  
**Regression name:** Publication-state/body contradiction regression  
**Owner:** `Bug-A` / `Bug-C` / `Bug-F`, `persist-terminal-outcome.ts` (`assertValidPublicationOutcome`)

**Input signal (matrix of contradiction scenarios):**

| Scenario | `publicationState` | Body Condition | Expected Error Code |
|---|---|---|---|
| S1 | `advisory` | null body | `ADVISORY_WITH_EMPTY_BODY` |
| S2 | `advisory` | canned envelope body | `CANNED_ENVELOPE_AS_ADVISORY` |
| S3 | `advisory` | empty `advisoryCauses` | `ADVISORY_WITHOUT_CAUSE` |
| S4 | `certified` | null body | `CERTIFIED_WITH_EMPTY_BODY` |
| S5 | `certified` | canned envelope body | `CANNED_ENVELOPE_AS_CERTIFIED` |
| S6 | `withheld` | empty `withheldCauses` | `WITHHELD_WITHOUT_CAUSE` |
| S7 | `withheld` | `withheld_unspecified` cause | `WITHHELD_UNSPECIFIED_CAUSE` |
| S8 | `failed` | empty `failureCause` AND empty `publicationReasonCode` | `FAILED_WITHOUT_REASON` |

**Expected behavior for all scenarios:**
1. `assertValidPublicationOutcome` throws synchronously with the expected error code in the message.
2. `persistTerminalTruthAtomic` rolls back — no DB row is written.
3. An error audit row is written: `action = 'publication_invariant_violation'`.

**Expected failure behavior (regression check):**
- For any scenario S1-S8: if the DB session row shows the contradictory `(publicationState, body)` combination after the persist attempt, the fixture FAILS.
- If `assertValidPublicationOutcome` does not throw for any of S1-S8, the fixture FAILS.

**Test ID reference:** `PSC-BODY-01`  
**Related invariant:** `INV-BSC-1` from `PUBLICATION_STATE_INVARIANTS.md §7`.

---

### 3.6 Bug-B: Standard Output Salvage — P11

**Regression ID:** `BUG-B-P11-01`  
**Regression name:** Standard-output salvage when runtime error marks session failed  
**Owner:** `Bug-B`, `finalization-gate.ts`

**Input signal:**
- Session where `finalStatus = 'failed'` is set by a runtime error injection.
- `synthesizedOutput` is null or empty.
- `standardOutput` contains ≥ 300 substantive characters (after sanitization).

**Expected behavior:**
1. `v2Pub` is promoted from `'failed'` → `'advisory'`.
2. `_stdSanitized` is passed to the resolver as `synthesizedOutput`.
3. The resolver evaluates the standard output through the integrity gate.
4. If the gate passes, the session is finalized as `certified` or `advisory`, NOT `failed`.
5. `advisoryReason` is populated with a non-empty cause.

**Expected failure behavior (regression check):**
- If the session is finalized as `failed` when `standardOutput` ≥ 300 chars, the fixture FAILS.
- If `synthesizedOutput` stored in DB is not derived from `standardOutput`, the fixture FAILS (except when the resolver's integrity gate explicitly rejected the content).

**Test ID reference:** `BUG-B-P11-01`

---

### 3.7 Bug-C / P12/P14: Withheld Despite Salvageable Standard Output

**Regression ID:** `BUG-C-P12-01`  
**Regression name:** `withheld` state despite passing standard output  
**Owner:** `Bug-C`, `finalization-gate.ts`

**Input signal:**
- Session where `v2Pub` would initially be `'withheld'` (synth is null or fails the resolver).
- `standardOutput` contains ≥ 300 substantive characters after `sanitizePublicOutput`.

**Expected behavior:**
1. `_stdSanitized` is passed to the resolver as `synthesizedOutput` (Bug-C path).
2. The resolver runs the integrity gate against `_stdSanitized`.
3. If the gate approves, the resolver returns `'certified'` or `'advisory'`.
4. The Bug-G promotion gate fires and the session is published as `advisory` (not `withheld`).
5. The `advisoryCauses` field includes `standard_output_salvaged`.

**Expected failure behavior (regression check):**
- If the session is finalized as `withheld` when `standardOutput` ≥ 300 chars AND the integrity gate would have passed, the fixture FAILS.

**Test ID reference:** `BUG-C-P12-01`

---

### 3.8 Retrieval Failure Regression

**Regression ID:** `ATT-RET-01`  
**Regression name:** Retrieval failure event emission  
**Owner:** `ATTACHMENT_PIPELINE_SPEC.md §7.2` (`RETRIEVAL_FAILURE` event)

**Input signal:**
- Session has one or more attachments.
- All attachments have `extractionStatus = 'failed'`.
- A phase execution is attempted that would use attachment chunks.

**Expected behavior:**
1. `attachedChunks = []` in the `ContextAssembly`.
2. An `audit_logs` row with `action = 'retrieval_failure'` exists for the phase execution.
3. `details.failureReason = 'all_extractions_failed'`.
4. `details.attachmentIds` lists all attachment IDs queried.
5. The phase proceeds to execute with the user prompt and phase system prompt only.
6. The session is NOT hardlocked solely because of retrieval failure.

**Expected failure behavior (regression check):**
- If no `retrieval_failure` audit row exists after the phase execution, the fixture FAILS.
- If the session is hardlocked with `hardlockReason` referencing attachment failure (without another cause), the fixture FAILS.

**Test ID reference:** `ATT-RET-01`

---

### 3.9 Attachment Provenance Hash Regression

**Regression ID:** `ATT-PROV-01`  
**Regression name:** Provenance hash round-trip integrity  
**Owner:** `ATTACHMENT_PIPELINE_SPEC.md §5`

**Input signal:**
- A known binary file (deterministic test fixture, e.g., 4,096 bytes of controlled content).
- Known expected SHA-256 hash computed offline.

**Expected behavior:**
1. `attachment_records.provenance_hash` stored after upload equals `hex(SHA-256(rawBytes))`.
2. The hash is computed before extraction — re-reading the raw file bytes and hashing produces the same value.
3. The hash does not change if the attachment row is updated (e.g., after extraction completes).
4. The hash is exactly 64 lowercase hex characters.

**Expected failure behavior (regression check):**
- If `provenanceHash` in the DB does not match the pre-computed SHA-256 of the file bytes, the fixture FAILS.
- If `provenanceHash` is null for a row with `extractionStatus = 'extracted'`, the fixture FAILS.

**Test ID reference:** `ATT-PROV-01`

---

## 4. Regression Matrix Summary Table

| Test ID | Bug Owner | Description | Key Assert |
|---|---|---|---|
| `BLOCK-LEAK-01` | Bug-A | BLOCK marker removed from published body | `containsBlockMarkers(body) === false` |
| `CANNED-ADV-01` | Bug-H | Canned envelope never published as advisory | `assertValidPublicationOutcome` throws `CANNED_ENVELOPE_AS_ADVISORY` |
| `SANITIZE-BYPASS-01` | Bug-A (secondary) | Sanitizer called before persist | V1 mirror = `sanitizePublicOutput(finalAnswer)` |
| `ATT-TRUNC-01` | ATTACHMENT_TRUNCATION | Max 500 chunks stored; event fires | `audit_logs` has `attachment_truncation`; `chunkCount = 500` |
| `PSC-BODY-01` | Bug-A/C/F | All 8 contradiction scenarios throw | `assertValidPublicationOutcome` throws for S1-S8 |
| `BUG-B-P11-01` | Bug-B / P11 | Salvage `std` when session is `failed` | Final state ≠ `failed` when `std ≥ 300 chars` |
| `BUG-C-P12-01` | Bug-C / P12/P14 | Salvage `std` when initially `withheld` | Final state ≠ `withheld` when `std ≥ 300 chars` + gate pass |
| `ATT-RET-01` | RETRIEVAL_FAILURE | Event fires on extraction-failed attachments | `audit_logs` has `retrieval_failure`; phase continues |
| `ATT-PROV-01` | Provenance | SHA-256 hash round-trips correctly | `provenanceHash = hex(SHA-256(rawBytes))` |

---

## 5. Per-Fixture Rollout and Test-Environment Policy

All fixtures must be implemented as deterministic unit/integration tests that can run in CI without live model calls. Phase execution that normally triggers model providers must be stubbed or mocked for regression purposes. The test stubs must be tagged `regression_lock: 1325` so they are discoverable as a group.

Each fixture must:
1. Assert the exact error code or audit action listed in the fixture definition.
2. Assert the absence of the failure mode (the DB state that would indicate a regression).
3. Be tagged with the test ID (e.g., `// TEST: BLOCK-LEAK-01`) as a comment in the test file for traceability.

---

## 6. Rollout Strategy

This document governs task 1325F (Regression Lock & Test Fixtures). Rollout is gated behind 1325E being merged and production-verified.

### 6.1 Rollout Phases for 1325F

| Phase | Action | Verification |
|---|---|---|
| Phase 1 | Implement all 9 fixtures as unit/integration tests tagged `regression_lock: 1325` | All fixtures pass in CI with no live model calls |
| Phase 2 | Add fixtures to the CI pipeline as a required gate (`npm run test:regression-lock`) | CI blocks merge if any fixture fails |
| Phase 3 | Verify fixtures against production-captured sessions (using recorded inputs/outputs as stubs) | Each fixture correctly identifies its target bug class in historical regression scenarios |
| Phase 4 | Lock fixture set — any future change to the affected code paths requires a fixture update to be merged alongside | Enforce via CI check that removes the `regression_lock: 1325` skip annotation before allowing the fix to merge |

### 6.2 Test Environment Policy

All 9 fixtures MUST:
- Run without live model provider calls (use recorded stubs or mock responses).
- Complete within 10 seconds per fixture in CI.
- Assert both the positive case (no regression present) and the failure case (regression correctly detected).
- Be tagged with their test ID (e.g., `// TEST: BLOCK-LEAK-01`) for automated traceability.

---

## 7. Rollback Criteria

Regression fixtures (1325F) are test-only and do not modify production code. "Rollback" in this context means:

**If a fixture produces false positives** (fires on sessions that are not regressions):
- Disable the specific fixture with a `skip` annotation.
- File a targeted bug describing the false-positive scenario.
- Fix the fixture's assertion logic (NOT the production code) to correctly distinguish regression from correct behavior.

**If a fixture fails to detect a regression** (false negative):
- Tighten the assertion — do not weaken it.
- If the regression cannot be caught by the existing fixture structure, add a new sub-fixture and extend the test ID (e.g., `BLOCK-LEAK-01b`).

**There is no global rollback for 1325F.** Individual fixtures can be disabled with `skip` while the false-positive is investigated, but the CI gate must be restored within 5 business days.

### 7.1 Named Failure Codes Reference

Each fixture is associated with one or more named failure codes that are expected to be thrown or logged:

| Test ID | Failure Code(s) |
|---|---|
| `BLOCK-LEAK-01` | No throw — asserts output state directly |
| `CANNED-ADV-01` | `CANNED_ENVELOPE_AS_ADVISORY` |
| `SANITIZE-BYPASS-01` | No throw — asserts output state directly |
| `ATT-TRUNC-01` | `attachment_truncation` (audit log action) |
| `PSC-BODY-01` | `ADVISORY_WITH_EMPTY_BODY`, `CANNED_ENVELOPE_AS_ADVISORY`, `ADVISORY_WITHOUT_CAUSE`, `CERTIFIED_WITH_EMPTY_BODY`, `CANNED_ENVELOPE_AS_CERTIFIED`, `WITHHELD_WITHOUT_CAUSE`, `WITHHELD_UNSPECIFIED_CAUSE`, `FAILED_WITHOUT_REASON` |
| `BUG-B-P11-01` | No throw — asserts final publication state |
| `BUG-C-P12-01` | No throw — asserts final publication state |
| `ATT-RET-01` | `retrieval_failure` (audit log action) |
| `ATT-PROV-01` | No throw — asserts hash equality |

---

## 8. Internal Consistency

- Bug codes Bug-A through Bug-I, P11, P12/P14 correspond to the internal post-mortem taxonomy referenced in `finalization-gate.ts` comments (Tasks #1280, #1300, #1302, #1306, etc.).
- The `ATTACHMENT_TRUNCATION` and `RETRIEVAL_FAILURE` event names in §3.4 and §3.8 are the canonical names from `ATTACHMENT_PIPELINE_SPEC.md §6`.
- The `assertValidPublicationOutcome` error codes in §3.2 and §3.5 are the exact strings thrown by `persist-terminal-outcome.ts` (verified against lines 76-182 of that file).
- The substantive-output threshold (300 chars) in §3.6 and §3.7 matches `PUBLICATION_STATE_INVARIANTS.md §3`.
- The provenance hash algorithm in §3.9 is `SHA-256 hex` as specified in `ATTACHMENT_PIPELINE_SPEC.md §5.1`.
