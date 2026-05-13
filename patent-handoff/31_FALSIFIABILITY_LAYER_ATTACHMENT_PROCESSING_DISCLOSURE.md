> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 31: Falsifiability Evaluation Layer & Attachment Processing System
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. Falsifiability Evaluation Layer

**Key implementation files:**
- `server/lib/falsifiability/evaluator.ts`
- `server/lib/falsifiability/aggregation.ts`
- `server/lib/falsifiability/capture.ts`
- `server/lib/falsifiability/timeframe-parser.ts`

### 1.1 Overview

The Falsifiability Evaluation Layer is an asynchronous post-synthesis accuracy ledger that tracks whether AI-generated conditional predictions can be empirically confirmed or refuted over time. This is a novel mechanism for epistemic self-accountability in AI output systems.

### 1.2 Falsifiability Capture (`capture.ts`)

At synthesis time, any claim with a conditional structure ("if X happens, then Y will occur by date Z") is extracted and validated for falsifiability before being tracked:

- **Observable condition requirement**: The claimed condition must be empirically observable (not vague or generic).
- **Rejection of vague phrasings**: Generic conditionals like "if things change" or "if conditions evolve" are structurally rejected.
- **Content hash**: Each accepted record is hashed to prevent duplicate tracking across re-runs.
- **Timeframe parsing**: Expected evaluation window is parsed from natural language into a machine-readable `evaluationDueAt` timestamp.
- **Non-blocking**: Capture failures never affect artifact publication.

Structural capture criteria:
1. Condition must be non-null and non-empty
2. Expected impact must not be vague (minimum specificity threshold)
3. Timeframe must be parseable or gracefully deferred to a 30-day grace window

### 1.3 Falsifiability Evaluator (`evaluator.ts`)

A background batch evaluator that periodically processes due falsifiability records. Key properties:

- **Honesty contract**: Never fabricates outcomes. Uses only internally available signal sources.
- **Conservative resolution**: When no confirming or refuting signal exists, resolves to `INCONCLUSIVE` rather than assuming either direction.
- **Three outcome states**: `HELD` (condition held), `FALSIFIED` (condition did not hold), `INCONCLUSIVE` (insufficient evidence).
- **Grace window**: Records with unparseable timeframes receive a configurable grace period (default 30 days) before resolving to INCONCLUSIVE.
- **Batch cap**: Processing is capped per tick (default 200 records) to bound database load.
- **Calibration feedback**: Resolved outcomes feed into the calibration profile updater for future run quality improvement.

### 1.4 Accuracy Ledger Aggregation (`aggregation.ts`)

A snapshot aggregation surface for admin visibility:

- Reports raw counts (total, pending, held, falsified, inconclusive) AND rates simultaneously.
- **Null-rate convention**: Rates are reported as `null` (not 0) when no resolved records exist, preventing misinterpretation of "no data" as "0% held."
- Rates are rounded to 4 decimal places.
- `asOfMs` timestamp included on every snapshot for temporal consistency.

### 1.5 Timeframe Parser (`timeframe-parser.ts`)

Converts natural language time expressions ("within 3 months", "by end of Q2", "in 6 weeks") into concrete `evaluationDueAt` timestamps. Unrecognized timeframes return `null` and trigger the grace window path.

### 1.6 Novelty

The system implements a **self-testing epistemic accountability loop** — AI outputs containing conditional predictions are automatically enrolled in a forward-looking verification ledger. This is structurally distinct from static hallucination detection (which checks outputs at generation time) because it tracks whether AI predictions prove accurate over real time.

---

## 2. Attachment Processing System

**Key implementation files:**
- `server/lib/attachment/chunker.ts`
- `server/lib/attachment/retriever.ts`
- `shared/attachment-truncation.ts`
- `shared/types/context-assembly.ts`

### 2.1 Overview

The Attachment Processing System enables multi-modal input by processing uploaded documents (text files, extracted content from images, PDFs) into structured, retrievable chunks for injection into the AI phase execution pipeline.

### 2.2 Deterministic Chunker (`chunker.ts`)

A deterministic, reproducible text segmentation algorithm:

- **Chunk size**: ~2,000 tokens (~8,000 characters at 4 chars/token)
- **Overlap window**: ~200 tokens (~800 characters) — each successive chunk overlaps with the prior for context continuity
- **Stride**: 7,200 characters (CHUNK_SIZE_CHARS − OVERLAP_CHARS)
- **Max chunks per document**: 500 (hard cap to prevent unbounded memory)
- **Byte range tracking**: UTF-8 byte offsets computed incrementally (O(n)) for exact provenance — `byteRangeStart` and `byteRangeEnd` are accurate for non-ASCII content
- **Truncation flag**: `wasTruncated=true` when max is hit; caller is responsible for emitting the ATTACHMENT_TRUNCATION audit event
- **Determinism guarantee**: Same input always produces same chunk boundaries — no randomness

### 2.3 BM25 Retrieval Engine (`retriever.ts`)

A query-time chunk selection engine using Okapi BM25 ranking:

- **Ranking algorithm**: BM25 — promotes chunks where query terms are rare across corpus (IDF) and appear at a saturation-bounded rate within the chunk (TF), normalized by chunk length
- **Token budget**: 30% of model context window allocated to attachment contribution
- **Model-specific context windows**: OpenAI = 128K tokens, Anthropic = 200K tokens, Gemini = 1M tokens
- **Priority order**: userPrompt > retrieved chunks > phaseSystemPrompt
- **Overflow handling**: Top-N chunks selected by score until budget exhausted; excluded chunks logged
- **No silent fallback**: If retrieval fails, caller receives empty chunks + `RETRIEVAL_FAILURE` audit event — no silent degradation

### 2.4 Context Assembly (`shared/types/context-assembly.ts`)

Typed structure defining how attachment chunks are assembled into model context:
- `AttachmentChunk` typed with `content`, `chunkIndex`, `charCount`, `byteRangeStart`, `byteRangeEnd`
- Context assembly priority ordering enforced at runtime

### 2.5 Attachment Truncation Contract (`shared/attachment-truncation.ts`)

Shared contract defining the ATTACHMENT_TRUNCATION audit event structure — ensures truncation is always recorded and visible.

### 2.6 Novelty

The attachment system's combination of (a) **deterministic chunk boundaries** (bit-exact reproducibility for audit purposes), (b) **BM25 corpus-level relevance scoring** (not simple keyword overlap), and (c) **strict budget enforcement with provenance tracking** constitutes a novel approach to multi-modal input processing in an AI governance context.

---

## 3. Novelty Summary for Attorney

| System | Key Novel Feature |
|--------|------------------|
| Falsifiability ledger | Self-testing epistemic loop — AI predictions enrolled in forward-looking verification; conservative INCONCLUSIVE resolution |
| Falsifiability capture | Observable-condition gate; vague-phrasing rejection; non-blocking capture |
| Accuracy aggregation | Null-rate convention prevents "no data" → "0% rate" misinterpretation |
| Deterministic chunker | Bit-exact reproducible chunk boundaries with UTF-8 byte provenance |
| BM25 retrieval | Corpus-level IDF scoring for chunk relevance; strict budget with no silent fallback |

---

## 4. Attorney Notes

- The Falsifiability Layer is potentially the most novel system in this document — no known prior art tracks AI conditional predictions in a forward-looking ledger with explicit HELD/FALSIFIED/INCONCLUSIVE resolution states.
- The "honesty contract" enforced in the evaluator (never fabricate HELD or FALSIFIED without confirming signal) has independent claim value as an epistemic control mechanism.
- The BM25 retrieval over attachment chunks (vs. simple keyword overlap) may have prior art in classical IR; the novelty claim should focus on the governance-specific integration (budget enforcement, provenance tracking, audit event on failure).
- The deterministic chunker's byte-exact reproducibility may support an enablement argument for "reproducible execution" claims.
