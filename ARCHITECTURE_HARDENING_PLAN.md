# Architecture Hardening Plan
**Series:** 1325 — Attachment & Publication Integrity  
**Document:** 1325A-1 of 5  
**Status:** Specification — No production code modified  
**Date:** 2026-05-06

---

## 1. Purpose

This document is the root specification for the 1325 hardening series. It defines the canonical data contracts, rollout order, and rollback criteria that every child task (C through F) must satisfy. Every design decision in downstream tasks is traceable back to a named section here.

---

## 2. `AttachmentRecord` Schema

### 2.1 Field Definitions

| Field | Type | Nullable | Constraints | Description |
|---|---|---|---|---|
| `id` | `serial` | No | PK | Autoincrement primary key |
| `sessionId` | `integer` | No | FK → `sessions.id` | Owning session |
| `filename` | `text` | No | max 512 chars | Original filename as uploaded |
| `mimeType` | `text` | No | max 128 chars | MIME type (e.g. `text/plain`, `application/pdf`, `image/png`) |
| `sizeBytes` | `bigint` | No | ≥ 0 | Raw byte length of the original file |
| `extractedText` | `text` | Yes | — | Full plain-text extraction result; null if extraction failed |
| `extractionStatus` | `text` | No | enum: `pending\|extracted\|failed\|skipped` | Lifecycle state of text extraction |
| `extractionError` | `text` | Yes | — | Human-readable error from extraction; null when successful |
| `provenanceHash` | `text` | No | 64 hex chars (SHA-256) | Hash of raw file bytes for tamper-evidence |
| `chunkCount` | `integer` | Yes | ≥ 0 | Number of chunks produced; null before chunking |
| `storagePath` | `text` | Yes | max 1024 chars | Internal storage reference; null for inline-only attachments |
| `contentType` | `text` | No | enum: `text\|image\|binary` | Broad content class used for routing |
| `createdAt` | `timestamp` | No | default `CURRENT_TIMESTAMP` | Row creation time |
| `updatedAt` | `timestamp` | No | default `CURRENT_TIMESTAMP` | Last mutation time |

### 2.2 Constraints

- `extractionStatus` MUST be `extracted` before `extractedText` is used in any phase context assembly.  
- `provenanceHash` is computed from raw bytes before any transformation. It is immutable after the row is created.  
- `chunkCount` is populated atomically with chunk creation; it may not be updated independently after that write.  
- When `extractionStatus = 'failed'`, `extractedText` MUST be null and `extractionError` MUST be non-null.  
- When `extractionStatus = 'extracted'`, `extractedText` MUST be non-null and non-empty.  

### 2.3 Insert Schema (Drizzle-Zod mapping reference)

The authoritative Drizzle table definition is the source of truth. The insert schema omits `id`, `createdAt`, `updatedAt`, and `chunkCount` (all server-assigned). The required insert fields are:

```
sessionId, filename, mimeType, sizeBytes, extractionStatus,
provenanceHash, contentType
```

Optional insert fields: `extractedText`, `extractionError`, `storagePath`.

---

## 3. `ContextAssembly` Contract

The `ContextAssembly` contract defines how a phase prompt is assembled when attachment chunks are present. It enforces strict separation between three layers so validators and prompt-hashes can distinguish them independently.

### 3.1 Layer Definitions

| Layer | Field on context object | Priority rank | Description |
|---|---|---|---|
| User Prompt | `userPrompt` | 1 (highest) | The user's typed question/statement exactly as submitted |
| Retrieved Chunks | `attachedChunks` | 2 | Ordered array of attachment text chunks selected for this phase call |
| Phase System Prompt | `phaseSystemPrompt` | 3 (lowest) | The phase's instruction block from the protocol definition |

### 3.2 Assembly Rules

1. **Separation is mandatory.** These three layers MUST NOT be concatenated into a single opaque string before phase execution. Each layer flows as a distinct object property through the executor and retry-manager.
2. **Injection point.** Attachment chunks are injected as a dedicated context block in the system message, bounded by `[SOURCE DOCUMENT]` / `[END SOURCE DOCUMENT]` delimiters (already established at `retry-manager.ts` line 302-309). The `attachedChunks` layer populates this block.
3. **User prompt immutability.** `userPrompt` MUST NOT be modified, truncated, or annotated by the chunking or retrieval subsystem.
4. **Prompt hash scope.** The prompt hash (`hashPrompt`) MUST cover all three layers. Changes to any layer produce a different hash.
5. **Overflow handling.** When assembled context exceeds the model context window after chunk selection, the post-selection overflow resolution policy from `RETRIEVAL_AND_CONTEXT_POLICY.md §3` applies in this order: (a) `phaseSystemPrompt` is trimmed to its minimum viable length first (lowest-priority layer); (b) if still over, additional `attachedChunks` are dropped lowest-rank-first until the context fits. `userPrompt` is invariant under all conditions and is never modified. Neither `userPrompt` nor `phaseSystemPrompt` is ever truncated during the chunk selection loop itself — overflow resolution is strictly a post-selection step.

### 3.3 `ContextAssembly` TypeScript Interface (normative reference)

```typescript
interface ContextAssembly {
  userPrompt: string;                // never null; never modified
  attachedChunks: AttachedChunk[];   // may be empty; ordered by retrieval rank
  phaseSystemPrompt: string;         // phase instruction block
}

interface AttachedChunk {
  attachmentId: number;              // FK to attachment_records.id
  chunkIndex: number;                // 0-based position within the attachment
  text: string;                      // chunk content
  tokenEstimate: number;             // estimated token count for budget tracking
  byteStart: number;                 // byte offset in extractedText where chunk begins
  byteEnd: number;                   // byte offset in extractedText where chunk ends
  provenanceHash: string;            // SHA-256 of the parent AttachmentRecord raw bytes
}
```

---

## 4. Rollout Order: Child Tasks C → D → E → F

Tasks must be executed in the order below. Each task has a hard gate: it MUST NOT begin until its predecessor has been merged and verified in production.

| Order | Task | Slug | Dependency | What it adds |
|---|---|---|---|---|
| 1 | Attachment Storage & Provenance Layer | 1325C | This document (1325A) | `attachment_records` table, extraction pipeline, provenance hash |
| 2 | Retrieval & Context Assembly Layer | 1325D | 1325C merged | Chunking engine, retrieval ranking, `ContextAssembly` builder |
| 3 | Publication State Enforcement | 1325E | 1325D merged | Hard gate enforcement for certified/advisory/withheld/failed invariants |
| 4 | Regression Lock & Test Fixtures | 1325F | 1325E merged | Regression fixture suite, named test IDs from `REGRESSION_LOCK_MATRIX.md` |

### 4.1 Verification Gates Between Tasks

After merging each task, verify the following before allowing the next to begin:

**After 1325C:**
- `attachment_records` table exists with all columns from §2.1.
- Provenance hash round-trips correctly (hash of raw bytes stored = hash computed on re-read).
- Extraction failure records are written with null `extractedText` and non-null `extractionError`.

**After 1325D:**
- Chunk count matches `chunkCount` column.
- Retrieved chunk order is deterministic for identical inputs.
- No user-prompt content appears in `attachedChunks`.

**After 1325E:**
- No session row may be persisted with `publicationState = 'advisory'` and an empty body.
- No session row may be persisted with `publicationState = 'certified'` and a canned envelope body.

**After 1325F:**
- All named test IDs from `REGRESSION_LOCK_MATRIX.md` pass.

---

## 5. Rollback Criteria

### 5.1 1325C Rollback Triggers

Roll back 1325C if:
- `attachment_records` writes fail with > 0.1% error rate in the first 24 hours.
- Provenance hash mismatches are detected at read time.
- Any existing session flow (non-attachment) regresses in the audit log.

**Rollback action:** Drop the `attachment_records` table migration. The sessions table and existing pipeline are not modified by 1325C, so rollback is non-destructive.

### 5.2 1325D Rollback Triggers

Roll back 1325D if:
- Phase prompts contain user-prompt content inside `[SOURCE DOCUMENT]` blocks (layer violation).
- Chunk retrieval returns zero chunks for inputs known to have extracted text.
- Token budget overruns occur (phase context exceeds 100% of model window).
- Any existing phase execution error rate increases by > 5% relative.

**Rollback action:** Disable the `ContextAssembly` injection path via feature flag. Existing `sourceDocumentText` injection at `retry-manager.ts` line 302 remains as the fallback.

### 5.3 1325E Rollback Triggers

Roll back 1325E if:
- `assertValidPublicationOutcome` throws on sessions that previously completed successfully.
- `certified` rate drops by > 10% relative in the first 48 hours with no input distribution change.
- Any `advisory` session is rendered with an empty body in the public UI.

**Rollback action:** Revert the invariant enforcement changes. The publication-state columns retain their values; the enforcement gate is disabled via feature flag.

### 5.4 1325F Rollback Triggers

Regression fixtures are test-only. Rollback is not applicable for 1325F; disable failing fixtures individually with `skip` annotations and file a targeted bug.

---

## 6. Named Failure Cases and Codes

The following failure cases are defined by this document and must be handled explicitly by child tasks.

| Code | Raised By | Trigger Condition | Required Handling |
|---|---|---|---|
| `ATTACHMENT_SCHEMA_VIOLATION` | 1325C storage layer | `AttachmentRecord` insert attempted with missing required fields | Reject insert; return 400 to upload caller |
| `PROVENANCE_HASH_MISSING` | 1325C storage layer | `provenanceHash` is null or not 64 hex chars at write time | Reject insert; log as hard error; do not store partial row |
| `EXTRACTION_CONFLICT` | 1325C extraction pipeline | `extractionStatus = 'extracted'` but `extractedText` is null (or vice versa) | Log `EXTRACTION_CONFLICT` to audit; set `extractionStatus = 'failed'`; continue |
| `CONTEXT_LAYER_VIOLATION` | 1325D assembly layer | `userPrompt` content detected inside `[SOURCE DOCUMENT]` block | Log `CONTEXT_LAYER_VIOLATION` to audit; abort phase call; do not persist phase output |
| `TOKEN_BUDGET_OVERRUN` | 1325D retrieval layer | Assembled context exceeds 100% of model context window after all trimming | Log `TOKEN_BUDGET_OVERRUN`; drop all chunks; proceed with user prompt + system prompt only |
| `CHUNK_COUNT_INTEGRITY` | 1325C/1325D | `attachment_records.chunk_count` does not match actual stored chunk rows | Log `CHUNK_COUNT_INTEGRITY`; treat as retrieval failure for this attachment |

---

## 7. Edge-Case Handling Table

| Edge Case | Affected Layer | Expected Behavior |
|---|---|---|
| Upload of a zero-byte file | 1325C extraction | `extractionStatus = 'failed'`; `extractionError = 'empty_extraction_result'`; row persisted with null `extractedText` |
| Upload of a file with MIME type `image/*` | 1325C routing | `contentType = 'image'`; `extractionStatus = 'skipped'`; image passed via `imageData` context path, not chunked |
| Two identical files uploaded in the same session | 1325C storage | Two separate `attachment_records` rows with the same `provenanceHash`; both processed independently |
| File upload succeeds but extraction times out | 1325C extraction | `extractionStatus = 'failed'`; `extractionError = 'extraction_timeout'`; `RETRIEVAL_FAILURE` fires at phase time |
| Session has attachments but none were extracted successfully | 1325D retrieval | `attachedChunks = []`; `RETRIEVAL_FAILURE` event logged; phase executes with user prompt + system prompt only |
| ContextAssembly built for a phase where the protocol definition has no system prompt | 1325D assembly | `phaseSystemPrompt = ''`; assembly continues normally; no error |
| Total context (all three layers) fits in model window without any trimming | 1325D assembly | No trimming applied; all layers passed through verbatim; this is the normal case |
| Total context exceeds model window even after all chunks are dropped | 1325D assembly | `TOKEN_BUDGET_OVERRUN` failure code logged; user prompt + minimum system prompt submitted; advisory degradation possible |
| `provenanceHash` collision between two different files | 1325C storage | Treated as two independent attachments; hash collision is logged as an informational `PROVENANCE_HASH_COLLISION` advisory event; both rows stored |

---

## 8. Test Strategy

### 8.1 Unit Tests (per child task)

**1325C:**
- Verify `AttachmentRecord` insert schema rejects rows missing required fields.
- Verify `provenanceHash = hex(SHA-256(rawBytes))` for deterministic test fixtures.
- Verify that `extractionStatus = 'failed'` rows always have null `extractedText` and non-null `extractionError`.

**1325D:**
- Verify `ContextAssembly` layer separation: `userPrompt` content does not appear in the `attachedChunks` block.
- Verify prompt hash covers all three layers (changing any layer changes the hash).
- Verify token budget calculation for each supported model context window.

**1325E:**
- Verify all 8 publication-state/body contradiction scenarios throw the expected error codes (see `REGRESSION_LOCK_MATRIX.md §3.5`).
- Verify that `assertValidPublicationOutcome` runs before the database write.

**1325F:**
- All 9 named regression fixtures from `REGRESSION_LOCK_MATRIX.md` pass in CI without live model calls.

### 8.2 Integration Tests (cross-task)

- Upload → extract → chunk → retrieve → assemble full pipeline: verify `provenanceHash` round-trips, chunk count matches `chunkCount` column, retrieved chunks appear in phase prompt inside `[SOURCE DOCUMENT]` delimiters.
- Simulate extraction failure: verify phase executes without chunks, `RETRIEVAL_FAILURE` fires, session is not hardlocked.
- Simulate > 500-chunk document: verify `ATTACHMENT_TRUNCATION` fires and chunk count is capped.

### 8.3 Regression

See `REGRESSION_LOCK_MATRIX.md` for the complete fixture list (9 named test IDs).

---

## 9. Failure Code and Event Glossary

This appendix is the canonical reference for all named failure codes and audit events introduced by the 1325 series. Child tasks 1325C–F MUST use these exact codes; no synonyms or variants are permitted.

### Events (written to `audit_logs`)

| Event (`action` field) | Defined In | Fires When |
|---|---|---|
| `attachment_truncation` | `ATTACHMENT_PIPELINE_SPEC.md §6.1` | Extracted text exceeds the 500-chunk ceiling; chunks ≥ 500 not materialized |
| `retrieval_failure` | `ATTACHMENT_PIPELINE_SPEC.md §6.2` | Phase retrieval returns zero usable chunks (4 conditions: all extractions failed / zero stored / query error / no chunks fit budget) |
| `retrieval_overflow` | `RETRIEVAL_AND_CONTEXT_POLICY.md §6.3` | Chunks exist but some are dropped to fit the 30% token budget; at least one chunk IS returned |
| `publication_invariant_violation` | `PUBLICATION_STATE_INVARIANTS.md §2` | `assertValidPublicationOutcome` detects a state/body contradiction in dry-run mode |

### Thrown Error Codes (raise/throw in code; not audit events)

| Code | Raised By | Defined In |
|---|---|---|
| `ATTACHMENT_SCHEMA_VIOLATION` | 1325C storage insert | `ARCHITECTURE_HARDENING_PLAN.md §6` |
| `PROVENANCE_HASH_MISSING` | 1325C storage insert | `ARCHITECTURE_HARDENING_PLAN.md §6` |
| `EXTRACTION_CONFLICT` | 1325C extraction pipeline | `ARCHITECTURE_HARDENING_PLAN.md §6` |
| `CONTEXT_LAYER_VIOLATION` | 1325D assembly layer | `ARCHITECTURE_HARDENING_PLAN.md §6` |
| `TOKEN_BUDGET_OVERRUN` | 1325D retrieval layer | `ARCHITECTURE_HARDENING_PLAN.md §6` |
| `CHUNK_COUNT_INTEGRITY` | 1325C/D cross-check | `ARCHITECTURE_HARDENING_PLAN.md §6` |
| `ADVISORY_WITH_EMPTY_BODY` | 1325E finalization | `PUBLICATION_STATE_INVARIANTS.md §2` |
| `CANNED_ENVELOPE_AS_ADVISORY` | 1325E finalization | `PUBLICATION_STATE_INVARIANTS.md §2` |
| `ADVISORY_WITHOUT_CAUSE` | 1325E finalization | `PUBLICATION_STATE_INVARIANTS.md §2` |
| `CERTIFIED_WITH_EMPTY_BODY` | 1325E finalization | `PUBLICATION_STATE_INVARIANTS.md §2` |
| `CANNED_ENVELOPE_AS_CERTIFIED` | 1325E finalization | `PUBLICATION_STATE_INVARIANTS.md §2` |
| `WITHHELD_WITHOUT_CAUSE` | 1325E finalization | `PUBLICATION_STATE_INVARIANTS.md §2` |
| `WITHHELD_UNSPECIFIED_CAUSE` | 1325E finalization | `PUBLICATION_STATE_INVARIANTS.md §2` |
| `FAILED_WITHOUT_REASON` | 1325E finalization | `PUBLICATION_STATE_INVARIANTS.md §2` |

---

## 10. Internal Consistency Notes

- The `ContextAssembly` contract in §3 is the normative definition for `RETRIEVAL_AND_CONTEXT_POLICY.md §3` (context-priority ordering).
- The `AttachmentRecord` schema in §2 is the normative source for `ATTACHMENT_PIPELINE_SPEC.md §6` (provenance hash algorithm).
- The rollback criteria in §5 reference the publication-state invariants defined in `PUBLICATION_STATE_INVARIANTS.md`.
- The child-task gate in §4 references the named regression owners in `REGRESSION_LOCK_MATRIX.md`.
- The named failure codes in §6 are referenced by the regression fixtures in `REGRESSION_LOCK_MATRIX.md §3`.
- The edge-case table in §7 is consistent with the edge-case tables in `ATTACHMENT_PIPELINE_SPEC.md §7`, `RETRIEVAL_AND_CONTEXT_POLICY.md §8`, and `PUBLICATION_STATE_INVARIANTS.md §10`.
