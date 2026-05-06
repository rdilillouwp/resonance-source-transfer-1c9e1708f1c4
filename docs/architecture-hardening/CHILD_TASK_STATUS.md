# CHILD TASK STATUS TRACKER
**RESONANCE Runtime Engine — Epic #1325 (Parent)**
**Updated**: 2026-05-06

This document tracks the completion status of all six child tasks in the Architecture Hardening Epic. Tasks must be merged in dependency order. Any regression detected at a given step blocks all downstream steps.

---

## Dependency Order & Status

| Task | Title | Depends On | Status | Merged |
|---|---|---|---|---|
| **#1325A** | Architecture Specification & Invariant Definition | — | ✅ COMPLETE | 2026-05-06 |
| **#1325B** | Regression Lock Ratchet | — (parallel with A) | ⏳ PENDING | — |
| **#1325C** | Attachment Storage & Provenance Layer | A | ⏳ PENDING | — |
| **#1325D** | Deterministic Chunking & Ingestion Audit Logs | C | ⏳ PENDING | — |
| **#1325E** | Retrieval & Context Assembly Replacement | D | ⏳ PENDING | — |
| **#1325F** | Publication & Quality Hardening Final Pass | E + B | ⏳ PENDING | — |

---

## Global Rules Gate (must be satisfied before each merge)

- [ ] Child task compiles independently (`npm run check` passes)
- [ ] All existing tests pass (`test:unit`, `test:contracts`, `verify-pipeline`)
- [ ] Regression fixtures from #1325B are green (once #1325B is merged)
- [ ] Post-#1307 baseline behavior is preserved (no functional regression)
- [ ] No publication safeguard weakened, no knowledge-gap behavior removed
- [ ] No silent prompt flattening introduced
- [ ] No audit logging bypass introduced

---

## #1325A Completion Summary

**Deliverables produced:**
- `docs/architecture-hardening/ARCHITECTURE_HARDENING_PLAN.md` — master plan, dependency graph, global invariants, per-domain decisions, rollout/rollback
- `docs/architecture-hardening/ATTACHMENT_PIPELINE_SPEC.md` — schema, chunking algorithm, provenance hash, failure cases, test strategy
- `docs/architecture-hardening/PUBLICATION_STATE_INVARIANTS.md` — PI-1 through PI-4 formal definitions, quality gate rejection codes, enforcement architecture
- `docs/architecture-hardening/RETRIEVAL_AND_CONTEXT_POLICY.md` — ContextAssembly contract, token budget policy, retrieval strategies, migration plan
- `docs/architecture-hardening/REGRESSION_LOCK_MATRIX.md` — 11 regression fixtures registered (BUG-A/B/C/D/F/G/H/I, P11, P12, P14)

**Invariant cross-reference confirmed:**
- PI-1/PI-2/PI-3/PI-4 violation responses are consistent across ARCHITECTURE_HARDENING_PLAN.md and PUBLICATION_STATE_INVARIANTS.md.
- Overflow chunk retention policy is consistent: ARCHITECTURE_HARDENING_PLAN.md §6.1 and ATTACHMENT_PIPELINE_SPEC.md §4–5 both specify "store all, tag overflow with `is_overflow_chunk=true`, never discard."
- Schema authority is canonical: document-level aggregates (`total_chunk_count`, `overflow_chunk_count`, `chunking_version`, `extraction_method`) on `source_documents`; per-chunk fields (index, byte range, text, provenance hash, overflow flag) as rows in `source_document_chunks`.
- Column names verified: `is_overflow_chunk` (per-chunk boolean in `source_document_chunks`), `overflow_chunk_count` (aggregate integer on `source_documents`), `was_truncated` (legacy boolean on `source_documents`, always `false` for new uploads). No `overflow_truncated` column exists.
- FC-6 assertion crash: `failed` state routing is consistent across all documents.

---

## Next Steps

1. **#1325B** (Regression Lock Ratchet) — can start immediately, no dependencies. Implement 11 deterministic fixture files in `server/__tests__/regression/`. See `REGRESSION_LOCK_MATRIX.md` for each fixture's triggering input, correct behavior, and regression signal.

2. **#1325C** (Attachment Storage) — begins after #1325A is merged. Implement schema migration for `source_document_chunks` table per `ATTACHMENT_PIPELINE_SPEC.md` Section 4.

3. **#1325D → #1325E → #1325F** — follow in sequence after C is stable.
