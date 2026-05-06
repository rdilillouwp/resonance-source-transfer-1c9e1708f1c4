# ATTACHMENT PIPELINE SPECIFICATION
**RESONANCE Runtime Engine — Epic #1325 / Child Task #1325C + #1325D**
**Version**: 1.0.0 | **Status**: APPROVED FOR IMPLEMENTATION
**Generated**: 2026-05-06

---

## 1. Purpose

This document formally specifies the replacement architecture for the attachment ingestion pipeline. The current system stores uploaded documents as a single flat scalar (`extractedText`) and injects the entire text wholesale into every phase's system prompt, with a silent 150,000-character truncation. This specification replaces that with a provenance-tracked, chunked, selectively retrieved architecture.

---

## 2. Current Architecture (Baseline to Preserve)

```
Upload → pdf-parse/mammoth → extractedText.slice(0, 150000) → source_documents.extractedText
                                                                         │
                          retry-manager.ts:301 ← sourceDocumentText ←───┘
                                    │
                    [SOURCE DOCUMENT]\n{full text}\n[END SOURCE DOCUMENT]
                    injected into system message on every phase call
```

**Problems with current architecture:**
- Silent truncation at 150K chars with no per-chunk provenance
- Full document injected on every phase (token-wasteful; no relevance)
- No audit trail for what text was seen by which phase
- Token contribution unaccounted in phase budget calculations
- `wasTruncated` flag in DB but no chunk-level granularity

---

## 3. Target Architecture

```
Upload → Extractor → ChunkingModule → chunk_store (source_document_chunks table)
                          │
                   provenanceHash per chunk
                          │
RetryManager ← RetrievalLayer ← phase prompt keywords
      │              │
      │         scores chunks (keyword overlap / positional)
      │         selects top-N within token budget
      │
  ContextAssembly {
    userPrompt,
    attachedChunks: [{ chunkId, filename, chunkIndex, byteRange, text }],
    phaseSystemPrompt,
    attachmentTokenBudget
  }
      │
  LLM call with labeled context block
```

---

## 4. Schema Changes

### 4.1 Extended `source_documents` Table

Add the following columns to the existing `source_documents` table (additive migration):

```sql
ALTER TABLE source_documents
  ADD COLUMN extraction_method TEXT NOT NULL DEFAULT 'pdf-parse',
  ADD COLUMN total_chunk_count INTEGER,
  ADD COLUMN chunking_version TEXT NOT NULL DEFAULT 'v1',
  ADD COLUMN overflow_chunk_count INTEGER NOT NULL DEFAULT 0;
```

Remove the effective truncation but keep `was_truncated` as legacy compatibility (set to `false` for all new documents; preserved for old records).

### 4.2 New `source_document_chunks` Table

```sql
CREATE TABLE source_document_chunks (
  id                SERIAL PRIMARY KEY,
  source_document_id INTEGER NOT NULL REFERENCES source_documents(id) ON DELETE CASCADE,
  session_id        TEXT NOT NULL,
  chunk_index       INTEGER NOT NULL,         -- 0-based; determines reading order
  byte_range_start  INTEGER NOT NULL,         -- byte offset in original extracted text
  byte_range_end    INTEGER NOT NULL,         -- byte offset in original extracted text
  char_count        INTEGER NOT NULL,         -- character count of this chunk's text
  text              TEXT NOT NULL,            -- the chunk's actual text content
  provenance_hash   TEXT NOT NULL,            -- SHA-256(chunk_index || text)
  is_overflow_chunk BOOLEAN NOT NULL DEFAULT FALSE,  -- true for chunk_index >= 50; lowest retrieval priority
  created_at        TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_source_document_chunks_doc_id ON source_document_chunks(source_document_id);
CREATE INDEX idx_source_document_chunks_session ON source_document_chunks(session_id);
CREATE UNIQUE INDEX idx_source_document_chunks_doc_order ON source_document_chunks(source_document_id, chunk_index);
```

---

## 5. Chunking Module Specification

### 5.1 Parameters

| Parameter | Value | Rationale |
|---|---|---|
| `CHUNK_TARGET_CHARS` | 8,000 | ~2,000 tokens at average 4 chars/token |
| `CHUNK_OVERLAP_CHARS` | 200 | Preserves sentence continuity at boundaries |
| `MAX_CHUNKS_PER_DOCUMENT` | 50 | Retrieval priority threshold — NOT a storage cap. All chunks are stored. Chunks beyond index 49 are tagged `is_overflow_chunk=true` and given lowest retrieval priority. No chunk is ever discarded silently. |
| `CHUNKING_VERSION` | `"v1"` | Bumped if algorithm changes; old chunks remain valid under their version |

### 5.2 Algorithm

```
function chunkText(text: string): Chunk[] {
  chunks = []
  position = 0
  index = 0
  while position < text.length:
    end = min(position + CHUNK_TARGET_CHARS, text.length)
    atEnd = (end >= text.length)

    // Extend to next sentence boundary only when not at end of document
    if not atEnd:
      boundary = findNextSentenceBoundary(text, end, maxLookahead=200)
      if boundary found: end = boundary

    chunkText = text[position:end]
    isOverflow = (index >= MAX_CHUNKS_PER_DOCUMENT)
    chunks.append({
      index: index,
      byteStart: position,
      byteEnd: end,
      text: chunkText,
      provenanceHash: sha256(string(index) + "\x00" + chunkText),
      isOverflowChunk: isOverflow
    })

    // Termination: if we've reached the end of the document, stop.
    // This is a hard guarantee — position always advances forward.
    if atEnd:
      break
    position = end - CHUNK_OVERLAP_CHARS  // overlap for next chunk
    index++
  return chunks
}
```

**Termination guarantee**: The loop always terminates because:
1. `end = min(position + CHUNK_TARGET_CHARS, text.length)` — `end ≥ position + 1` (since `CHUNK_TARGET_CHARS ≥ 1`).
2. When `end = text.length` (i.e., `atEnd = true`), the loop breaks explicitly.
3. When `atEnd = false`, `position` advances to `end - CHUNK_OVERLAP_CHARS`. Since `CHUNK_OVERLAP_CHARS < CHUNK_TARGET_CHARS` (200 < 8000), `end - CHUNK_OVERLAP_CHARS > position`, guaranteeing forward progress every iteration.

### 5.3 Determinism Guarantee

Given identical input text, the chunking algorithm must always produce identical chunk boundaries, texts, and provenance hashes. The algorithm must not depend on timestamps, random seeds, or external state.

### 5.4 Storage on Upload

On every successful document upload:
1. Extract text (unchanged: pdf-parse for PDF, mammoth for .docx).
2. Run `chunkText()` on the full extracted text.
3. Persist all chunks to `source_document_chunks` in a single transaction.
4. Update `source_documents.total_chunk_count` and `chunking_version`.
5. Emit audit log entry: `ATTACHMENT_INGESTED` with chunk count, byte range, provenance hash of first and last chunk.

---

## 6. Provenance Hash

Each chunk's `provenance_hash` is computed as:

```
SHA-256(UTF-8(string(chunkIndex) + "\x00" + chunkText))
```

This hash must be:
- Stored in `source_document_chunks.provenance_hash`.
- Included in every retrieval decision audit log entry.
- Included in the `ContextAssembly.attachedChunks` array so the LLM call record carries full provenance.

---

## 7. Failure Cases

| Case | Trigger | Handling |
|---|---|---|
| **FC-1: Extraction failure** | pdf-parse / mammoth throws | Return 422 to client with `EXTRACTION_FAILED` code; no chunks stored |
| **FC-2: Image-only PDF** | Extracted text is empty or <50 chars | Return 422 with `NO_EXTRACTABLE_TEXT`; no chunks stored |
| **FC-3: Large document overflow** | Document >400K chars generates >50 chunks | Store ALL chunks. Tag chunks with `chunk_index >= 50` as `is_overflow_chunk=true`. Emit `ATTACHMENT_OVERFLOW` audit log with total char count and overflow chunk count. `overflow_truncated` is NOT set — nothing is discarded. Overflow chunks receive lowest retrieval priority score (0.0) and are only included if budget remains after high-priority chunks are selected. |
| **FC-4: Partial chunk write** | DB transaction fails mid-write | Rollback entire transaction; no partial chunks persisted; return 500 |
| **FC-5: Hash mismatch on retrieval** | Stored hash does not match recomputed hash | Emit `ATTACHMENT_CORRUPTION` audit log; exclude corrupted chunk from retrieval; do not surface to LLM |

---

## 8. Edge Cases

| Case | Handling |
|---|---|
| Document with no paragraph breaks | Chunking falls back to hard character boundary at `CHUNK_TARGET_CHARS` |
| Document with a single paragraph longer than `CHUNK_TARGET_CHARS` | Split at character boundary; overlap still applied |
| Document uploaded but session fails before phase execution | Chunks remain in DB; cleaned up by session GC after 30 days |
| Session retry with same documentId | Chunks already exist; chunking skipped; existing chunks used |
| Multiple documents per session | Each document chunked independently; retrieval pools all chunks from session |

---

## 9. Test Strategy

### Unit Tests (per-merge CI)
- `chunking.test.ts`: Given fixed input strings, assert exact chunk boundaries, char counts, and provenance hashes.
- `chunking-determinism.test.ts`: Run chunking twice on same input; assert byte-identical output.
- `chunking-overflow.test.ts`: Input 410K chars; assert ALL chunks are stored (count = ceil(410000 / ~8000) ≈ 52); assert chunks with `chunk_index >= 50` have `is_overflow_chunk=true` in `source_document_chunks`; assert `overflow_chunk_count` on `source_documents` equals the count of overflow chunks; assert legacy `was_truncated` on `source_documents` is `false` (nothing discarded).
- `chunking-empty.test.ts`: Empty string input; assert 0 chunks, no error.
- `chunking-boundary.test.ts`: Sentence boundary extension; assert chunk ends at period + space where possible.

### Integration Tests (per-merge CI)
- `attachment-pipeline.test.ts`: Upload a test PDF; assert chunks in DB with correct provenance hashes.
- `attachment-corruption.test.ts`: Corrupt a stored hash; assert chunk excluded from retrieval with audit log.

### Regression Fixtures (see REGRESSION_LOCK_MATRIX.md)
- Bug A: Silent truncation regression fixture.

---

## 10. Rollout Strategy

1. Deploy schema migration (additive only — no drops, no renames).
2. Enable chunking module behind `CHUNKING_ENABLED=true` feature flag.
3. New uploads go through chunking; existing sessions continue using `extractedText` scalar.
4. After 7 days of stable operation, deprecate scalar path.
5. At #1325E cutover: scalar path removed; `ContextAssembly` contract enforced.

---

## 11. Rollback Criteria

| Trigger | Action |
|---|---|
| Schema migration fails on deploy | Revert migration; columns are additive so reverting drops only new columns |
| Chunking module causes OOM in production | Set `CHUNKING_ENABLED=false`; scalar path automatically resumes |
| Provenance hash collisions detected | Bump `CHUNKING_VERSION` to `v2`; re-chunk all documents since epic deployment |
| `source_document_chunks` table corrupted | Restore from last DB snapshot; scalar path serves existing sessions |
