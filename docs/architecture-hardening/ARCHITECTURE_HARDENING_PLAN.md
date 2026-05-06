# ARCHITECTURE HARDENING PLAN
**RESONANCE Runtime Engine — Epic #1325**
**Version**: 1.0.0 | **Status**: APPROVED FOR IMPLEMENTATION
**Generated**: 2026-05-06

---

## 1. Executive Summary

This document is the master plan for the coordinated production-hardening pass that transforms the RESONANCE Runtime Engine from a "working experimental runtime" into an architecturally hardened, production-grade protocol platform. It covers six tightly bounded implementation domains that must be coordinated but executed in strict dependency order.

The triggering condition for this epic is a set of structural gaps discovered after Tasks #1280–#1310: (1) attachment documents are stored as flat text blobs and injected wholesale into every phase prompt, with silent 150,000-character truncation; (2) publication-state invariants are partially defined but not code-enforced at the persistence boundary; (3) known regression bugs are not locked as deterministic CI fixtures; and (4) the observability layer lacks structured, classified audit entries for the most critical pipeline events.

**Primary outcome**: All six domains hardened, all known regression bugs locked as fixtures, attachment provenance tracked end-to-end, context assembly governed by a formal `ContextAssembly` contract, and five permanent specification documents in the repository.

---

## 2. Scope

### In Scope
- Attachment pipeline: storage schema, chunking, retrieval, and context assembly contract
- Publication state: runtime invariant enforcement at the persistence boundary
- Regression lock: deterministic CI fixtures for all known bugs
- Quality gate: listicle rejection, fake-refusal detection, repair-pass constraints
- Observability: structured audit log schema with classified failure types
- This set of five specification documents

### Out of Scope
- UI changes or cosmetic updates of any kind
- New analysis types or phase additions
- Weakening or bypassing knowledge-gap, safety-block, or publication-safeguard behavior
- The full 15-prompt live regression suite (release gate only, not per-merge CI)
- Changes to authentication, billing, or admin panels unrelated to observability

---

## 3. Current State Baseline (Post-#1307)

| Component | Current Behavior | Gap |
|---|---|---|
| **Attachment storage** | Raw text in `source_documents.extractedText`; single scalar; no chunks | No provenance, no chunk index, silent truncation at 150K chars |
| **Attachment injection** | Full `sourceDocumentText` wrapped in `[SOURCE DOCUMENT]` tags in system message at `retry-manager.ts:301` | Entire document injected every phase; no relevance scoring; token budget unaccounted |
| **Publication states** | `certified / advisory / withheld / failed` with partial invariant assertions in `assertValidPublicationOutcome` and `enforcePipelineInvariants` | `advisory` minimum-length requirement not enforced (currently 200 chars, spec requires 300); no hard error on violation; fallback path not standardized |
| **Regression fixtures** | No deterministic per-merge CI fixtures for known bugs | Bugs A/B/C/D/F/G/H/I, P11, P12/P14, BLOCK leakage, canned advisory, sanitize bypass all unfixed in CI |
| **Quality gate** | Advisory/certified quality enforcement exists but lacks listicle detection and fake-refusal classification | Bullet-only outputs and "I cannot determine" envelopes can pass as advisory |
| **Audit logging** | Structured `audit_logs` table; no `event_category` field; no classified attachment pipeline events | No retrieval decisions, chunk events, or publication-state transitions are typed |

---

## 4. Child Task Dependency Graph

```
#1325A (Spec Docs)         #1325B (Regression Lock)
       │                           │
       ▼                           │
#1325C (Attachment Storage)        │
       │                           │
       ▼                           │
#1325D (Chunking + Audit Logs)     │
       │                           │
       ▼                           │
#1325E (Retrieval + Context)       │
       │                           │
       └───────────────────────────┤
                                   ▼
                          #1325F (Publication + Quality)
```

**Critical path**: A → C → D → E → F. B runs in parallel with A and must complete before F.

---

## 5. Global Invariants (Enforced Across All Children)

**INV-G1**: Every child task must compile, all existing tests must pass, and the task must be independently rollbackable before merge.

**INV-G2**: No child task may: redesign unrelated protocol layers, weaken publication safeguards, remove knowledge-gap behavior, silently fall back to prompt flattening, or bypass audit logging.

**INV-G3**: Post-#1307 baseline behavior is a hard constraint. Any regression against the locked baseline blocks merge.

**INV-G4**: The full 15-prompt live QA suite is a release gate only — it does NOT run per merge.

**INV-G5**: All structured audit log entries emitted by new code must classify failure type using the `AuditEventCategory` enum defined in `#1325D`.

---

## 6. Per-Domain Architecture Decisions

### 6.1 Attachment Storage (#1325C)
- Replace `sourceDocumentText` scalar with structured `AttachmentRecord` at context-assembly time.
- Schema authority: **document-level aggregate fields** (e.g., `total_chunk_count`, `overflow_chunk_count`, `chunking_version`, `extraction_method`) are added to `source_documents`. **Per-chunk fields** (chunk index, byte range, char count, text, provenance hash, overflow flag) live as rows in the new `source_document_chunks` table. These are distinct tables — see `ATTACHMENT_PIPELINE_SPEC.md` Section 4 for full column definitions.
- Remove the 150,000-char hard truncation. Replace with explicit chunk boundaries.
- All extracted text stored; overflow chunks stored but low-priority for retrieval scoring.

### 6.2 Chunking (#1325D)
- Target chunk size: 2,000 tokens / ~8,000 characters per chunk.
- Overlap window: 200 characters (last 200 chars of chunk N become first 200 chars of chunk N+1).
- Max chunk count: 50 (total ~400K chars storable per document).
- Overflow handling: store all chunks, retrieve selectively — never discard silently.
- Chunking is deterministic: same input text always produces identical chunk boundaries.

### 6.3 Retrieval (#1325E)
- Per-phase selective retrieval from stored chunks.
- Relevance strategy: keyword overlap (TF-weighted against phase prompt keywords); positional heuristics as fallback.
- Maximum attachment token budget per phase: 30% of model context window (target: ~30K tokens for 100K-window models).
- Context block format: explicit labeled sections (`[USER QUESTION]`, `[SOURCE: <filename>, chunk <N>, bytes <start>–<end>]`, `[END SOURCE]`).
- No silent fallback to full-document injection under any conditions.

### 6.4 Context Assembly Contract (#1325E)
```typescript
interface ContextAssembly {
  userPrompt: string;           // The user's typed input only — no attachment text
  attachedChunks: ChunkRef[];   // Selected chunks with full provenance labels
  phaseSystemPrompt: string;    // Phase-specific system instructions
  attachmentTokenBudget: number; // Enforced maximum tokens for all attachedChunks combined
}
```
All LLM calls in `retry-manager.ts` must accept and use `ContextAssembly`. No implicit string merging.

### 6.5 Publication Invariants (#1325F)
Four hard invariants enforced at `persist-terminal-outcome.ts`. Violation responses differ by invariant — see `PUBLICATION_STATE_INVARIANTS.md` for full formal definitions.

| Invariant | State | Violation Response |
|---|---|---|
| **PI-1** | `failed` | Synthesized output must be null or empty. If violated: block write; downgrade to emergency `advisory`; preserve output; emit `PI-1-VIOLATION` audit log. |
| **PI-2** | `withheld` | Synthesized output must be null, empty, or `CANONICAL_WITHHOLD_BODY`. If violated: block write; hard-fail session with empty output; emit `PI-2-BYPASS` CRITICAL audit log. Do NOT route to advisory — this is a suppression bypass. |
| **PI-3** | `advisory` | Synthesized output must be ≥300 chars AND have at least one degradation reason. If violated: attempt rescue; downgrade to `withheld` on rescue failure. |
| **PI-4** | `certified` | Synthesized output must be ≥300 chars AND all required validators must have passed. If violated: downgrade to `advisory` with cause `CERTIFICATION_CRITERIA_NOT_MET`. |

No PI violation is ever silent. All violations emit a typed audit log entry.

### 6.6 Quality Gate Hardening (#1325F)
Named rejection codes:
- `QG-LISTICLE`: Output is bullet-only with no connective reasoning between items.
- `QG-FAKE-REFUSAL`: Output matches canned "I cannot determine" pattern with no substantive reasoning.
- `QG-NO-DECISION-BOUNDARY`: Decision-type session output lacks an explicit recommendation.
- `QG-NO-CONDITIONAL-FRAMING`: Output lacks conditional framing where applicable.
Repair pass constraint: structural repair only (whitespace, formatting, paragraph joining). No semantic rewriting. No invented conclusions.

---

## 7. Rollout Strategy

1. All five spec documents merged first (this task, #1325A).
2. Regression lock ratchet (#1325B) merged in parallel — enables CI safety net before schema changes.
3. Attachment storage schema migration (#1325C) — additive only, no column drops until #1325F.
4. Chunking module + audit log schema (#1325D) — new code, no breaking changes to existing paths.
5. Retrieval + context assembly contract (#1325E) — replaces wholesale injection; existing path preserved as fallback during dark launch.
6. Publication + quality hardening (#1325F) — final pass; removes deprecated fallback paths; activates new invariant gates.

---

## 8. Rollback Criteria

| Task | Rollback Trigger | Rollback Procedure |
|---|---|---|
| #1325C | Schema migration breaks startup | Revert migration; schema is additive so reverting drops new columns only |
| #1325D | Chunking module causes OOM or test failures | Feature-flag `CHUNKING_ENABLED=false`; existing scalar path remains active |
| #1325E | Retrieval layer introduces latency regression >20% | Feature-flag `SELECTIVE_RETRIEVAL=false`; full-document injection resumes |
| #1325F | Publication invariant throws on legitimate advisory sessions | Revert `enforcePipelineInvariants` changes; restore previous assertion layer |

---

## 9. Success Criteria

- All six child tasks merged in dependency order with no baseline regression.
- Zero silent truncation events in post-deployment attachment ingestion.
- All known bug regression fixtures passing on every merge.
- Structured audit log entries emitted for every attachment event, state transition, rescue promotion, and sanitizer action.
- Publication state invariant violations result in auditable hard errors, never silent corruption.
- Five specification documents present in `docs/architecture-hardening/`.
