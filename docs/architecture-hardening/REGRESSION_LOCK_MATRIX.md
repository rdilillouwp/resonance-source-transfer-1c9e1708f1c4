# REGRESSION LOCK MATRIX
**RESONANCE Runtime Engine — Epic #1325 / Child Task #1325B**
**Version**: 1.0.0 | **Status**: APPROVED FOR IMPLEMENTATION
**Generated**: 2026-05-06

---

## 1. Purpose

This document is the authoritative registry of all known regression bugs that must be locked as deterministic CI fixtures running on every merge. Each entry defines: the bug identifier, the triggering input signal, the correct output behavior, and the regression history.

These fixtures run as part of `test:unit` and must pass before any merge is accepted. They do NOT require a live LLM call — all fixtures use deterministic, mocked input/output pairs.

---

## 2. Fixture Naming Convention

All fixtures live in `server/__tests__/regression/` with filename `regression-<bug-id>.test.ts`. Each fixture exports a named describe block: `describe("Regression Lock: <BUG-ID>", ...)`.

---

## 3. Bug Registry

### BUG-A: Silent Attachment Truncation

| Field | Value |
|---|---|
| **ID** | BUG-A |
| **Status** | OPEN — regression fixture must be added by #1325B |
| **Category** | `ATTACHMENT_TRUNCATION` |
| **Discovered** | Post-#1280 audit |
| **Description** | Documents exceeding 150,000 characters were silently truncated with no audit log entry and no client notification beyond the `wasTruncated` flag in the upload response. The client was not informed of which content was dropped. Phases received incomplete source material with no indication of the gap. |
| **Triggering Input** | Mock `sourceDocumentText` of 160,000 characters (exactly 10,000 beyond the limit). |
| **Correct Behavior** | After #1325C: no 150,000-char truncation; all chunks stored. Audit log emits `ATTACHMENT_INGESTED` with full char count and chunk count. `wasTruncated` on `source_documents` is `false` for new uploads. |
| **Regression Signal** | If the chunking pipeline stores fewer chunks than `ceil(160000 / 8000) = 20`, or if `wasTruncated` is set to `true`, or if no audit log entry is emitted — this bug has regressed. |
| **Fixture File** | `regression-bug-a.test.ts` |

---

### BUG-B: Canned Advisory Envelope

| Field | Value |
|---|---|
| **ID** | BUG-B |
| **Status** | OPEN — regression fixture must be added by #1325B |
| **Category** | `PRODUCT_FAILURE` |
| **Description** | The synthesis engine occasionally produced a canned advisory envelope — a fixed boilerplate string acknowledging limitations without substantive analysis — and the finalization layer passed it through as a valid advisory rather than triggering the rescue path. |
| **Triggering Input** | Mock synthesis output matching the pattern: `"Based on the available information, a complete analysis could not be performed. The system encountered [X]..."` with total length <300 chars. |
| **Correct Behavior** | PI-3 invariant fires. Rescue path is attempted. If rescue fails, state downgrades to `withheld`. The canned envelope never appears as an advisory output visible to users. |
| **Regression Signal** | If a `<300`-char advisory that matches the canned envelope regex is persisted in `publicationState = "advisory"` without an audit log rescue attempt — BUG-B regressed. |
| **Fixture File** | `regression-bug-b.test.ts` |

---

### BUG-C: BLOCK Marker Leakage

| Field | Value |
|---|---|
| **ID** | BUG-C |
| **Status** | OPEN — regression fixture must be added by #1325B |
| **Category** | `PRODUCT_FAILURE` |
| **Description** | Internal `BLOCK_*` markers used in the protocol pipeline (e.g., `BLOCK_WITHHOLD`, `BLOCK_SAFETY_GATE`, `BLOCK_HARDLOCK`) were found in sanitized public output in certain edge cases where the sanitizer was bypassed by the finalization rescue path. |
| **Triggering Input** | Mock synthesized output containing the literal string `BLOCK_WITHHOLD: source policy gate triggered` embedded mid-paragraph. |
| **Correct Behavior** | The sanitizer (`shared/sanitize-public-output.ts`) strips all `BLOCK_*` tokens before any output reaches `persist-terminal-outcome.ts`. The regex must match: `/\bBLOCK_[A-Z_]+[:\s]?[^\n]*/g`. After stripping, no substring matching `/BLOCK_[A-Z_]+/` appears in the persisted output. |
| **Regression Signal** | If persisted `synthesizedOutput` or `finalPublicAnswer` contains any match for `/BLOCK_[A-Z_]+/` — BUG-C regressed. |
| **Fixture File** | `regression-bug-c.test.ts` |

---

### BUG-D: Sanitize Bypass via Rescue Promotion

| Field | Value |
|---|---|
| **ID** | BUG-D |
| **Status** | OPEN — regression fixture must be added by #1325B |
| **Category** | `PRODUCT_FAILURE` |
| **Description** | The verified-phase rescue mechanism (which promotes the last `phase_passed` audit-log body when synthesis is empty) did not pass the promoted content through the public output sanitizer before persisting. This allowed internal phase outputs — which may contain protocol markers — to reach users unsanitized. |
| **Triggering Input** | Mock rescue scenario: synthesized output is empty; last passing phase body contains `BLOCK_SAFETY_GATE` marker. Rescue promotes this body. |
| **Correct Behavior** | Rescue-promoted content passes through `sanitizePublicOutput()` before being passed to `persist-terminal-outcome.ts`. No `BLOCK_*` markers in persisted output. |
| **Regression Signal** | If rescue-promoted output in `finalPublicAnswer` contains `BLOCK_*` markers — BUG-D regressed. (Note: BUG-D is distinct from BUG-C in that it specifically tests the rescue path, not the main synthesis path.) |
| **Fixture File** | `regression-bug-d.test.ts` |

---

### BUG-F: Failed Session with Non-Empty Body

| Field | Value |
|---|---|
| **ID** | BUG-F |
| **Status** | OPEN — regression fixture must be added by #1325B |
| **Category** | `PRODUCT_FAILURE` |
| **Description** | In certain hardlock scenarios, the finalization pipeline set `publicationState = "failed"` while retaining a non-empty `synthesizedOutput` from a partial synthesis run. This created a contradictory row: the session appeared failed but carried content. |
| **Triggering Input** | Mock `TerminalOutcome` with `publicationState = "failed"`, `synthesizedOutput = "Partial analysis: the subject exhibits..."` (220 chars). |
| **Correct Behavior** | PI-1 invariant fires. Write is blocked. Content is preserved under an emergency `advisory` state with cause `EMERGENCY_ADVISORY_FROM_FAILED`. Audit log emits `PI-1-VIOLATION`. |
| **Regression Signal** | Any DB row where `publication_state = 'failed'` AND `synthesized_output IS NOT NULL` AND `LENGTH(synthesized_output) > 0` — BUG-F regressed. |
| **Fixture File** | `regression-bug-f.test.ts` |

---

### BUG-G: Withheld State with Substantive Body

| Field | Value |
|---|---|
| **ID** | BUG-G |
| **Status** | OPEN — regression fixture must be added by #1325B |
| **Category** | `PRODUCT_FAILURE` |
| **Description** | Policy withhold decisions occasionally carried substantive synthesized output (not the canonical withhold envelope) in the `synthesizedOutput` column, creating a suppression bypass: the output was "withheld" at the publication level but the raw content was accessible in the DB. |
| **Triggering Input** | Mock `TerminalOutcome` with `publicationState = "withheld"`, `synthesizedOutput = "The analysis indicates a high probability of..."` (400 chars, not the withhold envelope). |
| **Correct Behavior** | PI-2 invariant fires. Write is blocked. Session is re-classified as `failed` with empty output. Critical audit log emitted with `PI-2-BYPASS`. |
| **Regression Signal** | Any DB row where `publication_state = 'withheld'` AND `synthesized_output IS NOT NULL` AND `synthesized_output != CANONICAL_WITHHOLD_BODY` — BUG-G regressed. |
| **Fixture File** | `regression-bug-g.test.ts` |

---

### BUG-H: Advisory Without Cause

| Field | Value |
|---|---|
| **ID** | BUG-H |
| **Status** | OPEN — regression fixture must be added by #1325B |
| **Category** | `PRODUCT_FAILURE` |
| **Description** | Advisory sessions were sometimes persisted with an empty `advisoryCauses` array. This made the degradation reason invisible to users and admins, defeating the auditability requirement for advisory outputs. |
| **Triggering Input** | Mock `TerminalOutcome` with `publicationState = "advisory"`, `advisoryCauses = []`, `synthesizedOutput` = 400-char string. |
| **Correct Behavior** | PI-3 fires on missing cause. A synthetic cause `"Degraded output — reason not recorded by pipeline"` is injected. Session persists as advisory. Audit log emits `PI-3-NO-CAUSE` warning. |
| **Regression Signal** | Any DB row where `publication_state = 'advisory'` AND `advisory_causes` is an empty array — BUG-H regressed. |
| **Fixture File** | `regression-bug-h.test.ts` |

---

### BUG-I: Certified Without Validator Metadata

| Field | Value |
|---|---|
| **ID** | BUG-I |
| **Status** | OPEN — regression fixture must be added by #1325B |
| **Category** | `PRODUCT_FAILURE` |
| **Description** | Sessions were occasionally certified without `truthIntegrityMetadata` present, meaning certification was granted without evidence of validator execution. |
| **Triggering Input** | Mock `TerminalOutcome` with `publicationState = "certified"`, `truthIntegrityMetadata = null`, `synthesizedOutput` = 500-char string. |
| **Correct Behavior** | PI-4 fires. Session downgraded to `advisory` with cause `CERTIFICATION_CRITERIA_NOT_MET`. Audit log emits `PI-4-DOWNGRADE`. |
| **Regression Signal** | Any DB row where `publication_state = 'certified'` AND `truth_integrity_metadata IS NULL` — BUG-I regressed. |
| **Fixture File** | `regression-bug-i.test.ts` |

---

### BUG-P11: Phase Output Leaked in Public Answer

| Field | Value |
|---|---|
| **ID** | BUG-P11 |
| **Status** | OPEN — regression fixture must be added by #1325B |
| **Category** | `PRODUCT_FAILURE` |
| **Description** | Internal phase output headers (e.g., `## Phase 3 Analysis`, `PHASE_RESULT:`) were found in the public-facing final answer after the sanitizer failed to strip phase-specific formatting markers. |
| **Triggering Input** | Mock synthesized output containing `## Phase 3 Analysis\n\nThe subject...` and `PHASE_RESULT: convergence confirmed`. |
| **Correct Behavior** | Sanitizer strips: all `## Phase N` headers, all `PHASE_RESULT:` tokens, all `Phase [0-9]+:` prefixes. None appear in persisted output. |
| **Regression Signal** | Persisted output matching `/##?\s*Phase\s+\d+/i` or `/PHASE_RESULT:/` — BUG-P11 regressed. |
| **Fixture File** | `regression-bug-p11.test.ts` |

---

### BUG-P12: Prompt Flattening Under Load

| Field | Value |
|---|---|
| **ID** | BUG-P12 |
| **Status** | OPEN — regression fixture must be added by #1325B |
| **Category** | `RETRIEVAL_FAILURE` |
| **Description** | Under high concurrency, the context assembly layer fell back to concatenating all available text (user prompt + attachment + prior phases) into a single undifferentiated string, losing all structural separation and provenance labels. |
| **Triggering Input** | Mock `ContextAssembly` with all fields, passed through a mock "high load" code path that concatenates all content. Assert the concatenation path is never reachable. |
| **Correct Behavior** | `ContextAssembly` type is the only accepted input to LLM calls. No code path exists that concatenates `userPrompt` and attachment text into a single string. |
| **Regression Signal** | Any function call where `userPrompt` and `attachedChunks[*].text` are concatenated into a single string argument to an LLM API call — BUG-P12 regressed. |
| **Fixture File** | `regression-bug-p12.test.ts` |

---

### BUG-P14: Attachment Token Overrun

| Field | Value |
|---|---|
| **ID** | BUG-P14 |
| **Status** | OPEN — regression fixture must be added by #1325B |
| **Category** | `RETRIEVAL_FAILURE` |
| **Description** | The attachment context block occasionally exceeded the configured token budget, causing the model to return truncated responses or context window errors for certain document sizes. |
| **Triggering Input** | Mock `assembleContext()` call with 20 chunks of 5,000 chars each (total 100,000 chars) and an `attachmentTokenBudget` of 10,000 tokens (~40,000 chars). The budget accommodates at most `floor(40,000 / 5,000) = 8` chunks. Assert that exactly 8 chunks are selected and the 9th is excluded. |
| **Correct Behavior** | Greedy selection stops when the running char total would exceed `attachmentTokenBudget * 4` (40,000 chars). Exactly 8 chunks are selected (8 × 5,000 = 40,000 ≤ 40,000); the 9th would bring the total to 45,000 > 40,000 and is excluded. |
| **Regression Signal** | Sum of `charCount` for selected chunks exceeds `attachmentTokenBudget * 4` (i.e., total selected chars > 40,000 in this fixture) — BUG-P14 regressed. |
| **Fixture File** | `regression-bug-p14.test.ts` |

---

## 4. Fixture Implementation Requirements

Each fixture file must:
1. Import no LLM client — all fixtures use mocked output.
2. Be runnable with `npx jest regression-bug-<id>` in isolation.
3. Complete in <500ms (no I/O, no network calls).
4. Export a clear `describe` block that identifies the bug by ID and name.
5. Include a comment block at the top with: bug ID, discovery date, status, and a one-sentence description.

---

## 5. CI Integration

All regression fixtures run as part of `test:unit`:
```json
"test:unit": "jest --testPathPattern='regression|unit'"
```

Merge gate: all regression fixtures must be green. A single failure blocks merge for the entire epic.

---

## 6. Future Bug Additions

New bugs discovered after #1325B merges are added to this matrix via a PR that:
1. Adds the bug entry to this document.
2. Adds the fixture file to `server/__tests__/regression/`.
3. Verifies the fixture fails against the unfixed code (confirming it catches the regression).
4. Merges only after the bug is fixed (fixture turns green).

---

## 7. Rollout Strategy

#1325B is a regression-lock-only task. No production behavior changes. Steps:
1. Add all 11 fixture files to `server/__tests__/regression/`.
2. Run `npx jest --testPathPattern='regression'` — fixtures against current code.
3. For fixtures that already pass (bug already fixed): mark with `// VERIFIED FIXED — locks regression`.
4. For fixtures that fail (bug present): document in PR; the fixture serves as the acceptance criterion for the fix.
5. All fixtures must be green before #1325B is merged.

---

## 8. Rollback Criteria

Regression fixtures are test-only — no production code changes. Rollback is not applicable. If a fixture itself is found to be incorrect (testing the wrong behavior), the fixture is updated via PR with an explanation of the correction.
