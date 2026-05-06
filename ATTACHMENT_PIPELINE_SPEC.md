# Attachment Pipeline Specification
**Series:** 1325 — Attachment & Publication Integrity  
**Document:** 1325A-2 of 5  
**Status:** Specification — No production code modified  
**Date:** 2026-05-06

---

## 1. Purpose

This document defines the complete technical specification for the attachment ingestion, extraction, chunking, and provenance pipeline. It is the authoritative reference for task 1325C (storage layer) and 1325D (retrieval layer). All implementation decisions in those tasks must be consistent with this document.

---

## 2. Chunk Parameters

### 2.1 Target Chunk Size

| Parameter | Value | Rationale |
|---|---|---|
| Target chunk size | 2,000 tokens (~8,000 characters) | Fits within a 30%-of-context token budget for a single chunk while leaving room for multiple chunks and the phase system prompt |
| Minimum chunk size | 100 tokens (~400 characters) | Avoids persisting fragments too short to be meaningful |
| Maximum chunk size (hard cap) | 2,500 tokens (~10,000 characters) | Allows the chunker to avoid splitting mid-sentence without exceeding budget headroom |

Character-to-token ratio used for estimation: **4 chars ≈ 1 token** (conservative for English prose; used for budget tracking only, not for billing).

### 2.2 Overlap Window

| Parameter | Value | Rationale |
|---|---|---|
| Overlap window | 200 tokens (~800 characters) | Preserves context across chunk boundaries for retrieval coherence |
| Overlap direction | Trailing overlap from previous chunk carried into the start of the next chunk | Standard sliding-window approach |

The overlap region is included in both the prior chunk's content and the next chunk's content. It is NOT deduplicated at retrieval time — if two adjacent chunks are both retrieved, the overlap region will appear twice in the context. The retrieval ranking policy (see `RETRIEVAL_AND_CONTEXT_POLICY.md §4.3`) accounts for this when calculating token budget consumption.

### 2.3 Maximum Chunk Count

| Parameter | Value | Rationale |
|---|---|---|
| Maximum chunks per attachment | 500 | Bounds storage for very large documents without silent discard |
| Maximum chunks per session (across all attachments) | 1,000 | Prevents combinatorial explosion for sessions with multiple attachments |

**When the 500-chunk ceiling is reached:** The pipeline materializes chunks 0-499 and fires an `ATTACHMENT_TRUNCATION` event (see §6.1) — this IS the overflow event. Extracted text that would produce chunk index ≥ 500 is not materialized. All chunks within the ceiling (0-499) are always stored; no materialized chunk is ever silently dropped. The ceiling applies to materialization and storage; it does not reduce retrieval beyond what was stored.

---

## 3. Overflow Handling

### 3.1 Core Policy

**Store all extracted chunks up to the materialized chunk ceiling; retrieve selectively from what is stored. Never discard silently.**

The "store all" principle means: every chunk that is materialized by the chunking algorithm (up to the 500-chunk ceiling) is persisted. No chunk that fits within the ceiling is ever dropped without an audit record. Content beyond the ceiling (i.e., extracted text that would require chunk index ≥ 500) is not materialized as a stored chunk — but this non-storage is never silent: the `ATTACHMENT_TRUNCATION` event (see §6.1) fires in every such case, recording how many chunks would have been required.

To be precise: "store all" applies to all materialized chunks. The ceiling caps materialization, not persistence. The distinction matters:
- Chunks 0-499 are always materialized AND stored.
- Extracted text beyond chunk 499 is NOT materialized (not converted to chunks) AND NOT stored, but IS explicitly flagged via `ATTACHMENT_TRUNCATION`.
- There is no path where a materialized chunk is silently discarded.

When an attachment's extracted text produces more chunks than the per-attachment maximum (500), the pipeline materializes chunks 0-499 and emits an `ATTACHMENT_TRUNCATION` event. The truncation is logged as an audit row with the session ID, attachment ID, total extracted token count, and the chunk count ceiling that was applied.

Chunks that would require index ≥ 500 are not stored. This is the only case where content is not stored — and it is never silent. The `ATTACHMENT_TRUNCATION` event fires in all such cases.

### 3.2 What Is Never Discarded Silently

The following must always produce an explicit event or error, never a silent drop:
- Content that exceeds the per-attachment chunk limit → `ATTACHMENT_TRUNCATION`
- Content that cannot be extracted from a file → `extractionStatus = 'failed'` + `extractionError` populated
- Content that is retrieved but cannot fit in the phase context window → logged overflow in the retrieval audit (not a named event, but not silent)

---

## 4. Extraction Failure Behavior

### 4.1 Failure Modes

| Failure Mode | `extractionStatus` | `extractionError` | `extractedText` |
|---|---|---|---|
| Unsupported file type | `failed` | `"unsupported_mime_type: <mimeType>"` | null |
| File too large for extraction | `failed` | `"file_too_large: <sizeBytes> bytes"` | null |
| Parser exception | `failed` | `"parser_exception: <sanitized error message>"` | null |
| Empty extracted content | `failed` | `"empty_extraction_result"` | null |
| Timeout during extraction | `failed` | `"extraction_timeout"` | null |
| Skipped (image content type) | `skipped` | null | null |

### 4.2 Extraction Failure at Phase Execution Time

When a session has one or more attachments with `extractionStatus = 'failed'`:
- The failed attachment(s) are excluded from context assembly.
- A `RETRIEVAL_FAILURE` event (see §7.2) is emitted once per phase execution that attempted to use the failed attachment.
- The phase continues execution with any successfully extracted attachment content.
- The session is NOT hardlocked solely because of attachment extraction failure.
- The `advisoryReason` field MAY be set to `attachment_extraction_failed` if the session reaches finalization with no other content.

### 4.3 Partial Extraction

Partial extraction (where some content is recovered before the extractor fails) is not currently supported. Extraction is atomic: either all extracted text is available, or none is. This constraint avoids ambiguity about which portion of a document was analyzed.

---

## 5. Provenance Hash Algorithm

### 5.1 Algorithm

**SHA-256 of the raw file bytes, hex-encoded (lowercase), 64 characters.**

```
provenanceHash = hex(SHA-256(rawFileBytes))
```

- Computed **before** any transformation (before encoding conversion, before text extraction, before chunking).
- Computed from the exact bytes as received from the client multipart upload.
- Stored in the `attachment_records.provenance_hash` column (64 hex chars).
- Immutable after row creation. No update path exists for this field.

### 5.2 Verification

An auditor can verify a stored attachment's provenance by:
1. Obtaining the original file bytes (from the upload, from a re-submission, or from the storage path).
2. Computing `hex(SHA-256(bytes))`.
3. Comparing to the stored `provenanceHash`.

Any mismatch indicates the file was modified after upload or the wrong file was stored.

### 5.3 Scope

The provenance hash covers only the raw file bytes. It does NOT cover:
- Extracted text (which may differ across extractor versions).
- Chunk boundaries (which may differ across chunker parameter changes).
- Session metadata.

---

## 6. Named Failure Events

### 6.1 `ATTACHMENT_TRUNCATION`

**Definition:** An `ATTACHMENT_TRUNCATION` event is raised when the chunking pipeline reaches the per-attachment chunk limit (500 chunks) before processing the entire extracted text, meaning that content from the attachment that was successfully extracted will NOT be stored as chunks and therefore will NOT be available for retrieval.

**Event fields (written to `audit_logs`):**

| Field | Value |
|---|---|
| `action` | `"attachment_truncation"` |
| `details.attachmentId` | The `attachment_records.id` of the affected attachment |
| `details.sessionId` | The owning session ID |
| `details.chunksStored` | Number of chunks actually stored (≤ 500) |
| `details.chunksWouldHaveBeenRequired` | Estimated total chunks if no limit applied |
| `details.truncationThreshold` | The limit that was applied (500) |
| `details.extractedTextLength` | Total character count of the extracted text |

**When it fires:** Once per attachment per chunking run, only when the chunk limit is hit.

**Downstream impact:** The session's context assembly will NOT have access to the truncated portion of the document. The system does not attempt to summarize or otherwise represent the missing content.

### 6.2 `RETRIEVAL_FAILURE`

**Canonical definition (normative across all five 1325A documents):**

A `RETRIEVAL_FAILURE` event is raised when the retrieval layer is asked to fetch attachment chunks for a phase execution AND cannot return any useful chunks. It fires in exactly four conditions:

| Condition | `failureReason` value |
|---|---|
| All attachments for the session have `extractionStatus = 'failed'` or `'skipped'` | `"all_extractions_failed"` |
| The retrieval query returns zero chunk rows despite stored chunks being present (indicates a DB or query bug) | `"zero_chunks_stored"` |
| The retrieval query raises a database-level error | `"retrieval_query_error"` |
| All retrieved chunks are individually oversized and are dropped by the token-budget check, leaving `attachedChunks = []` | `"no_chunks_fit_budget"` |

**The fourth condition** (`no_chunks_fit_budget`) is distinguished from a normal chunk-count overflow. Normal overflow logs `retrieval_overflow` and returns a reduced but non-empty `attachedChunks`. `RETRIEVAL_FAILURE` fires only when the result is completely empty.

**Event fields (written to `audit_logs`):**

| Field | Value |
|---|---|
| `action` | `"retrieval_failure"` |
| `details.sessionId` | The owning session ID |
| `details.phaseId` | The phase for which retrieval was attempted |
| `details.attachmentIds` | Array of attachment IDs that were queried |
| `details.failureReason` | One of: `"all_extractions_failed"`, `"zero_chunks_stored"`, `"retrieval_query_error"`, `"no_chunks_fit_budget"` |
| `details.error` | Sanitized error message (when `failureReason = "retrieval_query_error"`) |

**When it fires:** Once per phase execution where retrieval was attempted and produced zero usable chunks. Does NOT fire if any partial results are returned (even a single chunk).

**Downstream impact:** The phase executes without any attachment context. The `attachedChunks` array in `ContextAssembly` is empty. The phase system prompt and user prompt are unaffected.

---

## 7. Edge-Case Handling Table

| Edge Case | Behavior | Event |
|---|---|---|
| File uploaded with 0 bytes | `extractionStatus = 'failed'`, `extractionError = 'empty_extraction_result'` | None (not a truncation) |
| File content is all whitespace | `extractionStatus = 'failed'`, `extractionError = 'empty_extraction_result'` | None |
| File is an image (`contentType = 'image'`) | `extractionStatus = 'skipped'`, image passed via `imageData` context | None |
| Duplicate file upload in same session | Two separate `attachment_records` rows with same `provenanceHash`; both processed independently | None |
| Extractor produces more than 500 chunks | Store first 500 chunks; discard remainder | `ATTACHMENT_TRUNCATION` |
| All chunks retrieved exceed token budget | Apply retrieval ranking; select top N chunks within budget; log overflow | None (handled by retrieval policy) |
| Attachment referenced in phase but session has no attachments | `attachedChunks = []`; no event | None |
| Retrieval query fails at DB level | `attachedChunks = []`; phase continues | `RETRIEVAL_FAILURE` with `failureReason = 'retrieval_query_error'` |

---

## 8. Test Strategy

### 8.1 Unit Tests

- Hash correctness: verify `provenanceHash` for known byte sequences.
- Chunker: verify chunk count, size, and overlap for edge-length inputs.
- Extraction failure paths: verify each failure mode produces the correct `extractionStatus` and `extractionError`.

### 8.2 Integration Tests

- Upload a 10,000-token document; verify exactly 500 chunks stored and `ATTACHMENT_TRUNCATION` fires.
- Upload a document that fails extraction; verify phase executes without context and `RETRIEVAL_FAILURE` fires.
- Upload a valid document; verify `provenanceHash` matches `hex(SHA-256(rawBytes))` on re-read.

### 8.3 Regression Fixtures

See `REGRESSION_LOCK_MATRIX.md` for the named regression for `ATTACHMENT_TRUNCATION` (fixture `ATT-TRUNC-01`) and `RETRIEVAL_FAILURE` (fixture `ATT-RET-01`).

---

## 9. Rollout Strategy

This document governs task 1325C (Attachment Storage & Provenance Layer). Rollout is gated behind 1325A (this specification) being approved.

### 9.1 Rollout Phases for 1325C

| Phase | Action | Verification |
|---|---|---|
| Phase 1 | Apply `attachment_records` schema migration (additive only; no existing tables modified) | Verify migration completes; verify `attachment_records` table exists with all columns from §2.1 |
| Phase 2 | Deploy extraction pipeline in **dry-run mode** — files are accepted and stored, but `extractedText` is not populated | Verify upload endpoint accepts files; verify `attachment_records` rows are created; verify `provenanceHash` round-trips |
| Phase 3 | Enable extraction and chunking for **a canary set of file types** (plain text only) | Verify chunk counts, `ATTACHMENT_TRUNCATION` event emission, and `RETRIEVAL_FAILURE` for failed extractions |
| Phase 4 | Enable all supported MIME types; full production rollout | Monitor extraction error rate (target: < 5% of uploads); monitor `ATTACHMENT_TRUNCATION` frequency (informational) |

### 9.2 Monitoring Metrics During Rollout

- Upload endpoint error rate (target: 0 for valid files; 400 for schema violations).
- Extraction success rate (target: > 95% for supported MIME types).
- `provenanceHash` collision rate (informational; expected near zero).
- `ATTACHMENT_TRUNCATION` frequency (informational; expected for documents > ~4,000,000 characters).
- Existing session flow error rate (target: no regression — attachment storage is additive).

---

## 10. Rollback Criteria

Roll back 1325C (re-apply the reverse migration to drop `attachment_records`, disable the upload endpoint changes) if:

- Upload endpoint error rate exceeds 1% for valid files in the first 24 hours.
- Provenance hash mismatches are detected (computed hash ≠ stored hash) for more than 0 sessions.
- Any existing session flow (non-attachment) regresses in audit logs or error rate.
- `attachment_records` writes cause database lock contention affecting existing session writes.

**Rollback action:** The `attachment_records` table is entirely new and has no foreign keys into it from existing tables (sessions reference it, not the reverse). Dropping the table and reverting the upload endpoint changes is non-destructive. The sessions table and existing pipeline are unchanged.

**Recovery path:** Fix the specific failure (e.g., hash algorithm mismatch, MIME type routing error) and re-apply the migration.

---

## 11. Internal Consistency

- The `provenanceHash` algorithm in §5 is referenced by `ARCHITECTURE_HARDENING_PLAN.md §2.2`.
- The `ATTACHMENT_TRUNCATION` and `RETRIEVAL_FAILURE` event names in §6 are the canonical names used in `REGRESSION_LOCK_MATRIX.md`.
- The token estimates in §2 align with the 30%-of-context budget defined in `RETRIEVAL_AND_CONTEXT_POLICY.md §2`.
- The "store all materialized chunks, never discard silently" principle in §3.1 is consistent with `ARCHITECTURE_HARDENING_PLAN.md §7` (edge-case table) and `RETRIEVAL_AND_CONTEXT_POLICY.md §6.3`.
- The 500-chunk ceiling in §2.3 is a materialization limit, not a discard-without-notice limit; the `ATTACHMENT_TRUNCATION` event makes any non-materialized content explicitly observable, satisfying the "never discard silently" principle across all five documents.
