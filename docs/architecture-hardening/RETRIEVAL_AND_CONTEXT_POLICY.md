# RETRIEVAL AND CONTEXT ASSEMBLY POLICY
**RESONANCE Runtime Engine — Epic #1325 / Child Task #1325E**
**Version**: 1.0.0 | **Status**: APPROVED FOR IMPLEMENTATION
**Generated**: 2026-05-06

---

## 1. Purpose

This document defines the policy governing how attachment content is retrieved per-phase and assembled into the `ContextAssembly` object that is passed to every LLM call. It replaces the current wholesale-injection pattern with a selective, budget-governed, provenance-labeled retrieval layer.

---

## 2. Current Pattern (Baseline)

```typescript
// retry-manager.ts:301 (current behavior)
if (ctx.sourceDocumentText) {
  messages[0].content += `\n\n[SOURCE DOCUMENT]\n${ctx.sourceDocumentText}\n[END SOURCE DOCUMENT]`;
}
```

**Problems**:
- Entire document injected on every phase call regardless of relevance
- No token budget enforcement; large documents push phase-specific content out of the context window
- No provenance labels on which portion of the document was seen by which phase
- Silent fallback: if `sourceDocumentText` is empty, nothing is injected (correct), but truncation means the scalar may be missing the most relevant portion

---

## 3. Target Pattern

```typescript
// retry-manager.ts (target behavior)
const contextAssembly = await assembleContext({
  userPrompt: ctx.userInput,
  sessionId: ctx.sessionId,
  phaseId: phase.id,
  phaseSystemPrompt: phase.systemPrompt,
  attachmentTokenBudget: computeTokenBudget(ctx.modelContextWindow),
});

const messages = buildMessagesFromContextAssembly(contextAssembly);
```

---

## 4. ContextAssembly Contract

### 4.1 Type Definition

```typescript
interface ChunkRef {
  chunkId: number;           // source_document_chunks.id
  documentId: number;        // source_documents.id
  filename: string;          // source_documents.filename
  chunkIndex: number;        // 0-based position in document
  byteRangeStart: number;    // byte offset in original extracted text
  byteRangeEnd: number;      // byte offset in original extracted text
  charCount: number;         // character count of this chunk
  text: string;              // the chunk's actual text
  provenanceHash: string;    // SHA-256(chunkIndex || text)
  relevanceScore: number;    // 0.0–1.0; used for selection and ordering
}

interface ContextAssembly {
  userPrompt: string;              // User's typed input — no attachment text mixed in
  attachedChunks: ChunkRef[];      // Selected chunks, ordered by relevance score descending
  phaseSystemPrompt: string;       // Phase-specific system instructions
  attachmentTokenBudget: number;   // Max tokens budgeted for all attachedChunks combined
  totalChunksAvailable: number;    // Total chunks in session (for audit context)
  totalChunksSelected: number;     // Number of chunks actually included
  retrievalStrategy: RetrievalStrategy; // Which strategy was used
}

type RetrievalStrategy =
  | "bm25"                     // Okapi BM25 — IDF × TF-saturated, length-normalised (default)
  | "keyword_overlap"          // Legacy: TF-weighted keyword match against phase prompt
  | "positional_heuristic"     // Select first N + last N chunks
  | "full_document"            // Fallback: all chunks within budget
  | "no_attachment";           // No attachment in session
```

### 4.2 Separation Contract

The `ContextAssembly` type enforces a hard separation between:
1. **`userPrompt`** — what the user typed. Never contains attachment text.
2. **`attachedChunks`** — selected portions of the attachment with full provenance.
3. **`phaseSystemPrompt`** — phase instructions. Never contains attachment text.

This separation must be preserved through all downstream processing. No function may merge `userPrompt` and attachment text into a single string before the LLM call.

---

## 5. Token Budget Policy

### 5.1 Budget Calculation

```
attachmentTokenBudget = floor(modelContextWindow * ATTACHMENT_BUDGET_RATIO)
```

| Model Family | `modelContextWindow` | `ATTACHMENT_BUDGET_RATIO` | Max Attachment Tokens |
|---|---|---|---|
| GPT-4o (128K) | 128,000 | 0.30 | 38,400 |
| GPT-4o-mini (128K) | 128,000 | 0.30 | 38,400 |
| Claude 3.5 (200K) | 200,000 | 0.30 | 60,000 |
| Gemini 1.5 Pro (1M) | 1,000,000 | 0.20 | 200,000 |

**Rationale for 30% cap**: The remaining 70% must accommodate: phase system prompt (~5%), prior phase outputs (~25%), user prompt (~5%), and model response generation headroom (~35%).

### 5.2 Token Estimation

Token estimation uses a character-to-token ratio of 4:1 (conservative). Exact tokenization is NOT used (too slow per-phase). The estimate is:

```
estimatedTokens = ceil(charCount / 4)
```

### 5.3 Budget Enforcement

Chunks are scored and selected greedily by relevance score until the token budget is exhausted:

```
selected = []
tokensUsed = 0
for chunk in chunks sorted by relevanceScore DESC:
  estimate = ceil(chunk.charCount / 4)
  if tokensUsed + estimate <= attachmentTokenBudget:
    selected.append(chunk)
    tokensUsed += estimate
  else:
    break  // Hard stop — no silent overflow
```

If no chunks fit within the budget (single chunk too large), the first chunk is always included with a `BUDGET_OVERFLOW` warning in the audit log.

---

## 6. Retrieval Strategies

### 6.1 Keyword Overlap (Primary)

Extracts content-bearing terms from the phase system prompt (nouns, verbs; excludes stop words). Scores each chunk by TF-weighted keyword overlap:

```
relevanceScore(chunk) = sum(tf(term, chunk) for term in phaseKeywords) / len(phaseKeywords)
```

Where `tf(term, chunk)` = number of occurrences of `term` in `chunk.text`.

This strategy is used whenever there are ≥3 distinct content-bearing keywords in the phase prompt.

### 6.2 Positional Heuristic (Fallback)

Used when keyword extraction yields <3 terms. Selects:
- First `ceil(N/2)` chunks (introduction / context)
- Last `floor(N/2)` chunks (conclusions / summary)

Where N = number of chunks that fit within the budget.

### 6.3 Full Document (Emergency Fallback)

Used only when the document has ≤3 chunks and all fit within the token budget. Includes all chunks. Labeled as `full_document` in audit log.

### 6.4 No Attachment

Used when session has no attached document. `attachedChunks = []`. No injection.

---

## 7. Context Block Assembly Format

The assembled context block injected into the system message follows this exact format:

```
[ATTACHMENT: {filename}]
The following {totalChunksSelected} excerpt(s) from "{filename}" have been selected as relevant to this phase.

[SOURCE: {filename}, chunk {chunkIndex+1}, bytes {byteRangeStart}–{byteRangeEnd}]
{chunk.text}
[END SOURCE]

[SOURCE: {filename}, chunk {chunkIndex+1}, bytes {byteRangeStart}–{byteRangeEnd}]
{chunk.text}
[END SOURCE]

[END ATTACHMENT]
```

If `totalChunksSelected < totalChunksAvailable`, append:
```
Note: {totalChunksAvailable - totalChunksSelected} additional excerpt(s) from this document were not included in this phase due to context budget constraints.
```

---

## 8. Migration from Scalar Injection

### 8.1 Dark Launch Phase (#1325E)

During the dark launch period (immediately after #1325E merge):
- New sessions use `ContextAssembly` path.
- Existing sessions mid-execution continue on the scalar path (`sourceDocumentText`).
- Both paths emit audit logs with their respective strategy labels.

### 8.2 Cutover (#1325F)

After #1325F merge:
- Scalar path removed from `retry-manager.ts`.
- Sessions started before cutover and still active are allowed to complete on scalar path (identified by `chunking_version IS NULL` on their `source_documents` record).
- New uploads always use the chunked path.

### 8.3 No Fallback After Cutover

After #1325F cutover, there is **no silent fallback** to scalar injection. If chunk retrieval fails for a session:
1. Emit `RETRIEVAL_FAILURE` audit log with error details.
2. Proceed with `attachedChunks = []` (no attachment context for this phase).
3. Do NOT inject the full scalar text as a fallback.
4. The phase continues with user prompt only.

---

## 9. Failure Cases

| Case | Trigger | Handling |
|---|---|---|
| **FC-1: No chunks in DB for session** | Chunking disabled or upload pre-dates #1325C | Use scalar path if available; emit `RETRIEVAL_LEGACY_FALLBACK` audit log |
| **FC-2: All chunks exceed budget** | Single chunk larger than attachment budget | Include first chunk with `BUDGET_OVERFLOW` warning |
| **FC-3: Phase keyword extraction yields 0 terms** | Phase prompt is all stop words | Fall back to positional heuristic |
| **FC-4: Chunk text missing from DB** | Data corruption | Skip chunk; emit `RETRIEVAL_CHUNK_MISSING` audit log with chunk ID |
| **FC-5: Provenance hash mismatch** | Chunk corrupted in storage | Skip chunk; emit `ATTACHMENT_CORRUPTION` audit log |
| **FC-6: Multiple documents in session** | Future feature: multiple uploads | Pool all chunks from all documents; label each chunk with its source filename |

---

## 10. Edge Cases

| Case | Handling |
|---|---|
| Phase prompt in language other than English | Keyword extraction still applied; non-English stop words not filtered (acceptable degradation) |
| Chunk contains only whitespace | Skip chunk in scoring; include in count as `empty_chunk` |
| Budget = 0 (model context window misconfigured) | Include no chunks; emit `BUDGET_ZERO` audit log; proceed with user prompt only |
| `relevanceScore` tie between chunks | Tiebreak by `chunkIndex ASC` (preserve document reading order) |
| Session with no user prompt (edge case in API) | `userPrompt = ""` is valid; context assembly proceeds normally |

---

## 11. Audit Log Entries

Every `assembleContext()` call emits one audit log entry:

```json
{
  "eventType": "CONTEXT_ASSEMBLY",
  "eventCategory": "PRODUCT_FAILURE" | "RETRIEVAL_FAILURE" | null,
  "sessionId": "<string>",
  "phaseId": "<string>",
  "retrievalStrategy": "keyword_overlap" | "positional_heuristic" | "full_document" | "no_attachment",
  "totalChunksAvailable": <number>,
  "totalChunksSelected": <number>,
  "attachmentTokenBudgetAllotted": <number>,
  "attachmentTokensUsed": <number>,
  "chunkProvenanceHashes": ["<hash>", ...],
  "budgetOverflow": <boolean>,
  "timestamp": "<ISO8601>"
}
```

---

## 12. Test Strategy

### Unit Tests (per-merge CI)
- `retrieval-keyword.test.ts`: Fixed chunks + fixed phase prompt → assert expected chunk selection.
- `retrieval-budget.test.ts`: Chunks that exceed budget → assert hard stop at budget.
- `retrieval-positional.test.ts`: Phase with <3 keywords → assert positional fallback used.
- `context-assembly-separation.test.ts`: Assert `userPrompt` never contains chunk text.
- `context-block-format.test.ts`: Assert injected system message matches exact format spec.

### Integration Tests (per-merge CI)
- `context-assembly-e2e.test.ts`: Upload test PDF; run phase 1; assert audit log contains chunk hashes matching DB records.

---

## 13. Rollout Strategy

1. #1325E deploys `assembleContext()` as the new path, gated by `SELECTIVE_RETRIEVAL=true`.
2. Both paths (scalar and chunked) active simultaneously during dark launch.
3. Monitor audit logs for `RETRIEVAL_FAILURE` events over 48 hours.
4. After stability confirmed, set `SELECTIVE_RETRIEVAL=true` as default.
5. #1325F removes scalar path entirely.

---

## 14. Rollback Criteria

| Trigger | Action |
|---|---|
| Retrieval layer introduces >20% latency regression per phase | Set `SELECTIVE_RETRIEVAL=false`; scalar path resumes |
| Chunk selection produces consistently worse outputs (benchmark regression) | Tune keyword scoring weights; re-evaluate positional heuristic fallback thresholds |
| Budget overflow fires on >5% of sessions | Increase `ATTACHMENT_BUDGET_RATIO` to 0.35 for affected model families |
