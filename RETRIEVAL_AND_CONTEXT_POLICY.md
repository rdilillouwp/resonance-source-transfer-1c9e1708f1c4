# Retrieval and Context Policy
**Series:** 1325 — Attachment & Publication Integrity  
**Document:** 1325A-4 of 5  
**Status:** Specification — No production code modified  
**Date:** 2026-05-06

---

## 1. Purpose

This document defines the complete policy for how attachment chunks are retrieved and assembled into the phase context. It covers token budgets, retrieval ranking, context-priority ordering, chunk prioritization rules, overflow behavior, and source reference format. It is the authoritative reference for task 1325D (retrieval layer).

---

## 2. Maximum Attachment Token Budget Per Phase Call

### 2.1 Budget Allocation

The attachment token budget is a fraction of the model's context window, reserved exclusively for retrieved attachment chunks. It is computed per phase call.

**Target budget:** 30% of the model's effective context window.

| Model Context Window | Budget (30%) | Notes |
|---|---|---|
| 128,000 tokens (GPT-4o, Claude 3.5) | 38,400 tokens | Standard cap for most sessions |
| 32,000 tokens (older models) | 9,600 tokens | Smaller cap applies automatically |
| 200,000 tokens (Claude 3 Opus / extended) | 60,000 tokens | Cap applies; large docs benefit |

The budget is computed at retrieval time using the effective model for the phase (from `ctx.provider` and the resolved model name). If the model's context window cannot be determined, fall back to a conservative 32,000-token window (9,600-token budget).

### 2.2 Budget Partitioning

The full context window is divided as follows (approximate; actual per-phase values set by `getPhaseMaxTokenBudget`):

| Layer | Allocation | Priority |
|---|---|---|
| Phase system prompt | 15% | Reserved first |
| User prompt | 10% | Reserved second |
| Model response headroom | 45% | Reserved for output |
| **Attachment chunks (this policy)** | **30%** | Filled from remaining headroom |

The 30% attachment budget is a ceiling, not a floor. When an attachment budget would leave fewer than 5,000 tokens for model response, the attachment budget is reduced to maintain a minimum 5,000-token response headroom.

### 2.3 Budget Tracking

Token estimates are computed using the 4-chars-per-token heuristic defined in `ATTACHMENT_PIPELINE_SPEC.md §2.1`. Each retrieved `AttachedChunk` carries a `tokenEstimate` field that is consumed cumulatively during retrieval ranking (see §4).

---

## 3. Context-Priority Ordering

When the phase context is assembled, content is placed in the following strict priority order. Higher-priority layers are NEVER truncated to accommodate lower-priority layers.

| Priority | Layer | Description |
|---|---|---|
| 1 (highest) | `userPrompt` | The user's typed question/input, verbatim |
| 2 | `attachedChunks` | Retrieved attachment text, bounded by §2 budget |
| 3 (lowest) | `phaseSystemPrompt` | Phase instruction block from the protocol definition |

**Enforcement rule — post-selection context-window overflow only:** This rule applies after chunk selection is complete (i.e., the attachment budget in §2 has already been applied and the chunk set is fixed). If the combined size of the three assembled layers would still exceed the model context window, content is removed in reverse priority order:
1. `phaseSystemPrompt` is trimmed to its minimum viable length (defined as: the mandatory instruction lines only, removing any example, padding, or elaboration text).
2. `attachedChunks` are reduced further — lowest-ranked chunks are dropped first. Chunks are NEVER truncated mid-chunk; the whole chunk is either included or dropped.
3. `userPrompt` is NEVER modified.

This fallback rule is distinct from chunk selection overflow (§6). The 30% budget in §2 is sized to make this fallback fire only in extreme edge cases (user prompt extremely long, or model window very small). The budget table in §2.2 reserves 15% for system prompt before the chunk budget is allocated, so both should fit in normal operation without this fallback.

The `userPrompt` is invariant. It is passed through to every phase exactly as submitted by the user, at full length. No attachment retrieval logic, token budget calculation, or context assembly step may alter or truncate it.

---

## 4. Retrieval Ranking Strategy

### 4.1 Ranking Algorithm

Chunks are ranked for retrieval using a **semantic similarity score** between the chunk text and the user's prompt. The ranking produces a scored, ordered list from which the top N chunks (bounded by the token budget) are selected.

**Ranking inputs:**
- User prompt text (unmodified).
- Phase context hint (optional; the phase definition may supply a retrieval hint that augments the semantic query).
- All stored chunks for the session (cross-attachment).

**Ranking method:**
- Primary: cosine similarity of embeddings (chunk embedding vs. query embedding). Embeddings are computed using the same provider as the phase model where possible.
- Fallback (when embeddings unavailable): BM25 keyword overlap score.

When two chunks have identical scores, the tie-breaking order is:
1. Lower chunk index (earlier in document).
2. Lower attachment ID (earlier upload).

### 4.2 Chunk Selection Loop

```
budget_remaining = attachment_token_budget   // from §2
selected_chunks = []
for chunk in ranked_chunks (highest score first):
    if chunk.tokenEstimate <= budget_remaining:
        selected_chunks.append(chunk)
        budget_remaining -= chunk.tokenEstimate
    else if budget_remaining < MIN_CHUNK_TOKEN_THRESHOLD (100 tokens):
        break   // remaining budget too small for any useful chunk
    // continue to next chunk — do not drop all remaining chunks just
    // because one chunk doesn't fit
return selected_chunks
```

This greedy best-fit loop ensures high-relevance chunks are always preferred, even if they require skipping over lower-relevance chunks that would fit. The loop does NOT stop on the first chunk that doesn't fit; it continues attempting to fit smaller or more relevant subsequent chunks.

### 4.3 Overlap Deduplication at Retrieval Time

When two adjacent chunks are both selected, their overlap region (200 tokens by default; see `ATTACHMENT_PIPELINE_SPEC.md §2.2`) will appear twice in the assembled context. This is accepted behavior — it reinforces boundary context for the model. However, the overlap IS counted against the token budget for BOTH chunks (no deduplication discount).

---

## 5. Chunk Prioritization Rules

Beyond the base ranking in §4.1, the following prioritization rules apply in order:

| Rule | Priority | Description |
|---|---|---|
| **P1: Query relevance** | Highest | Semantic similarity to user prompt (§4.1) |
| **P2: Recency bias** | Secondary | For documents with temporal ordering (e.g., timestamped logs), prefer more recent chunks when scores are tied |
| **P3: Document completeness** | Tertiary | If the budget allows, prefer including at least one chunk from each attached document over multiple chunks from one document |
| **P4: Phase hint** | Additive | When the phase definition includes a retrieval hint, boost chunks matching the hint by +10% to their similarity score (additive) |

Rule P3 (document completeness) applies only when the budget would otherwise exclude an entire document. If including a representative chunk from an excluded document requires dropping a higher-ranked chunk from another document, P1 (query relevance) takes precedence — P3 does not override P1.

---

## 6. Overflow Behavior

### 6.1 Definition of Overflow

**Overflow** occurs when the full set of ranked chunks exceeds the attachment token budget (§2.1) and some chunks cannot be included.

### 6.2 Overflow Policy

Overflow is handled by the chunk selection loop in §4.2 — chunks that do not fit are simply not selected. This is NOT silent: every retrieval operation that results in overflow MUST write a log entry to `audit_logs` with:

| Field | Value |
|---|---|
| `action` | `"retrieval_overflow"` |
| `details.sessionId` | Session ID |
| `details.phaseId` | Phase for which retrieval was performed |
| `details.totalRankedChunks` | Total chunks in the ranked list |
| `details.selectedChunks` | Number of chunks actually selected |
| `details.totalRankedTokens` | Token estimate for the full ranked set |
| `details.selectedTokens` | Token estimate for the selected set |
| `details.overflowChunks` | Chunks that were excluded due to budget |

### 6.3 No Hidden Truncation

The overflow log entry is mandatory. There is no path where chunks are silently dropped without an audit record. This is consistent with the "never discard silently" principle from `ATTACHMENT_PIPELINE_SPEC.md §3.1`.

Overflow is NOT a failure event. It does not trigger `RETRIEVAL_FAILURE`. It is expected and normal for large documents; only the audit log entry is required.

---

## 7. Source Reference Format

Every retrieved chunk that is injected into the phase context carries a source reference. The source reference is a structured string used in audit logs, admin UIs, and (where exposed) user-facing provenance displays.

### 7.1 Format

```
{documentName}:{chunkIndex}:{byteStart}-{byteEnd}
```

**Field definitions:**

| Field | Type | Description |
|---|---|---|
| `documentName` | string | The `filename` field from `attachment_records`, sanitized (non-printable characters removed, max 256 chars) |
| `chunkIndex` | integer | 0-based chunk index within the parent attachment |
| `byteStart` | integer | Byte offset in `extractedText` where this chunk begins (inclusive) |
| `byteEnd` | integer | Byte offset in `extractedText` where this chunk ends (exclusive) |

**Example:**
```
report_q3_2025.pdf:4:16384-24576
```

This denotes chunk index 4 of the file `report_q3_2025.pdf`, covering bytes 16,384 through 24,575 of the extracted text.

### 7.2 Usage in Audit Logs

When chunks are injected into a phase prompt, the phase execution audit row (`phase_passed` action) includes a `details.chunkSources` array of source reference strings for all chunks used in that execution. This allows post-hoc auditors to identify exactly which portions of which documents influenced the model's response.

### 7.3 Usage in Phase Context Assembly

The source references are NOT injected into the model prompt itself (they are not visible to the model). They are metadata tracked by the retrieval layer and written to the audit log.

---

## 8. Edge-Case Handling Table

| Edge Case | Behavior |
|---|---|
| Session has no attachments | `attachedChunks = []`; no retrieval query; no overflow log |
| All attachments failed extraction | `attachedChunks = []`; `RETRIEVAL_FAILURE` event; no overflow log |
| Attachment token budget is 0 | Treated as "no attachment retrieval"; `attachedChunks = []`; advisory logged |
| Embeddings service unavailable | Fall back to BM25 ranking; log `retrieval_embedding_fallback` advisory event |
| User prompt is extremely long (> 10% of context) | Budget is recalculated: attachment budget = 30% of (context - userPrompt tokens); minimum response headroom preserved |
| Phase has no retrieval hint | Rule P4 not applied; base scoring from P1-P3 only |
| Single chunk exceeds entire attachment budget | Chunk is DROPPED (not truncated); consistent with §4.2 rule that chunks are never truncated mid-chunk. A `retrieval_overflow` audit log entry is written (same as any other overflow case). If no chunks fit at all, `RETRIEVAL_FAILURE` fires with `failureReason = "no_chunks_fit_budget"` (see `ATTACHMENT_PIPELINE_SPEC.md §6.2` for the canonical four-condition definition). |

---

## 9. Test Strategy

### 9.1 Unit Tests

- Token budget calculation for each model context window.
- Chunk selection loop: verify greedy best-fit for known inputs.
- Overlap handling: verify overlap tokens are counted for both adjacent chunks.
- Source reference format: verify correct string for known chunk fields.

### 9.2 Integration Tests

- Upload a 50,000-character document; verify selected chunks do not exceed 30% of the model window.
- Upload two documents with known relevance ordering; verify higher-relevance document chunks are prioritized.
- Trigger overflow; verify `retrieval_overflow` audit log entry is written.
- Verify user prompt is byte-identical after retrieval assembly (immutability check).

### 9.3 Regression Fixtures

See `REGRESSION_LOCK_MATRIX.md` for fixtures covering attachment truncation and retrieval failure regressions.

---

## 10. Rollout Strategy

This document governs task 1325D (Retrieval & Context Assembly Layer). Rollout is gated behind 1325C being merged and production-verified.

### 10.1 Rollout Phases for 1325D

| Phase | Action | Verification |
|---|---|---|
| Phase 1 | Deploy chunking and retrieval engine in **read-only shadow mode** — chunks are computed and stored but NOT injected into phase prompts | Verify chunk counts, provenance hashes, and `retrieval_overflow` events in audit logs |
| Phase 2 | Enable `ContextAssembly` injection for a **canary traffic slice (5%)** via feature flag `RETRIEVAL_CONTEXT_INJECTION` | Compare phase execution quality metrics (validator pass rates, certified rate) between canary and control |
| Phase 3 | Ramp to **50% traffic** with continuous monitoring | Abort if certified rate drops by > 5% relative |
| Phase 4 | Full rollout; remove canary flag | Confirm `retrieval_overflow` events are within expected range for the document size distribution |

### 10.2 Monitoring Metrics During Rollout

- Phase execution error rate (target: no regression vs. pre-1325D baseline).
- `retrieval_overflow` audit log frequency (informational; expected to increase as attachment usage grows).
- `RETRIEVAL_FAILURE` event rate (target: 0 for sessions without failed-extraction attachments).
- `certified` + `advisory` combined session rate (target: no regression).
- Phase prompt token counts (target: ≤ 100% of model context window on every phase call).

---

## 11. Rollback Criteria

Roll back 1325D (disable `ContextAssembly` injection, revert to existing `sourceDocumentText` injection at `retry-manager.ts` line 302) if:

- Phase prompts contain user-prompt content inside `[SOURCE DOCUMENT]` blocks (layer boundary violation).
- Phase execution error rate increases by > 5% relative within 24 hours of canary rollout.
- Token budget overruns occur (phase context exceeds 100% of model window; would manifest as provider `context_length_exceeded` errors).
- `RETRIEVAL_FAILURE` fires for sessions that have successfully extracted attachments (indicates a retrieval query bug).
- The `certified` + `advisory` combined session rate drops by > 8% relative.

**Rollback action:** Set `RETRIEVAL_CONTEXT_INJECTION = false` via feature flag. The existing `sourceDocumentText` single-block injection at `retry-manager.ts` line 302 remains active as the fallback — sessions with attachments continue to receive document context, just without the structured retrieval layer. The `attachment_records` table and all stored chunks are unaffected by the rollback; they can be re-enabled when the issue is resolved.

---

## 12. Internal Consistency

- The 30% budget in §2 is consistent with `ARCHITECTURE_HARDENING_PLAN.md §3.2` (token budget referenced in ContextAssembly contract).
- The context-priority ordering in §3 (user prompt > chunks > system prompt) is the normative definition that `ARCHITECTURE_HARDENING_PLAN.md §3.2` references.
- The system-prompt trimming rule in §3 is a post-selection fallback only, consistent with `ARCHITECTURE_HARDENING_PLAN.md §3.2 rule 5` (chunks do not cause system-prompt truncation during selection).
- The chunk source reference format in §7 is used by `REGRESSION_LOCK_MATRIX.md` fixture `ATT-PROV-01` to verify provenance trails.
- The "never discard silently" principle in §6.3 mirrors `ATTACHMENT_PIPELINE_SPEC.md §3.1`.
- The "chunks are never truncated mid-chunk" rule in §3 and §4.2 is consistent with the edge-case table in §8 (single oversized chunk is dropped, not truncated).
