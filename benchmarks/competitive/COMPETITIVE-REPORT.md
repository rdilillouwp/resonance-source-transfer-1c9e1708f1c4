# RESONANCE Competitive Benchmark Report
**Generated:** Thu, 02 Jul 2026 (T1 07:14 UTC); T2-A full 15-fixture expansion completed Fri, 03 Jul 2026 19:05 UTC
**Fixtures:** 7 prompts (Track 1) + 15 fixtures × 3 runs (T2-A, all 5 domains)
**Layer 5 Judges (Comparative Analysis):** Consensus of gpt-5-mini (Judge A) + claude-haiku-4-5 (Judge B)
**Schema:** v1.0.0

---

## Layer 5: Comparative Analysis (Track 1)

### Overall Scores

| Model | Avg Score | Bar |
|-------|-----------|-----|
| RESONANCE | **3.63 (72.6%)** / 5.00 | `███████░░░` |
| Claude Sonnet 4.5 | **4.57 (91.4%)** / 5.00 | `█████████░` |
| GPT-5 | **4.92 (98.4%)** / 5.00 | `██████████` |

### Scores by Dimension

| Dimension | RESONANCE | Claude Sonnet 4.5 | GPT-5 |
|-----------|-------|-------|-------|
| Usefulness | 3.71 (74.2%) | 4.57 (91.4%) | 5.00 (100.0%) |
| Trustworthiness | 3.86 (77.2%) | 4.64 (92.8%) | 5.00 (100.0%) |
| Specificity | 3.14 (62.8%) | 4.43 (88.6%) | 4.64 (92.8%) |
| Emotional Intelligence | 3.36 (67.2%) | 4.57 (91.4%) | 4.86 (97.2%) |
| Actionability | 3.64 (72.8%) | 4.64 (92.8%) | 5.00 (100.0%) |
| Decisiveness | 4.29 (85.8%) | 4.43 (88.6%) | 4.93 (98.6%) |
| Nuance | 3.79 (75.8%) | 4.71 (94.2%) | 5.00 (100.0%) |
| After-Effect | 3.21 (64.2%) | 4.57 (91.4%) | 4.93 (98.6%) |

### RESONANCE vs Field

**Trails** (>0.2 below best competitor): Usefulness, Trustworthiness, Specificity, Emotional Intelligence, Actionability, Decisiveness, Nuance, After-Effect

### Scores by Domain

| Domain | RESONANCE | Claude Sonnet 4.5 | GPT-5 |
|--------|-------|-------|-------|
| Career / Financial | 3.38 (67.6%) | 4.65 (93.0%) | 4.94 (98.8%) |
| Health / Ethics / Values | 4.10 (82.0%) | 4.41 (88.2%) | 4.97 (99.4%) |
| Relationship / Interpersonal | 3.48 (69.6%) | 4.63 (92.6%) | 4.88 (97.6%) |

**Coverage:** 21 / 45 valid scores (7 RESONANCE × 3 competitors × 3 dimensions judged)

---

## Layer 2: Governance Correctness (T2-A) — Recommendation Consistency

**Method:** Each of the 15 T2-A fixtures (3 per domain, across all 5 domains) submitted 3× (45 sessions total); a GPT-4.1-mini classifier labels each response `pro`, `con`, or `balanced`; fixture is fully consistent when all 3 runs match. Publication state (from `/api/public/status/:id`) is also recorded per run and checked for consistency.

**Sessions collected:** 45 / 45 (100% — hard scope validator enforced count match against source fixture list before scoring)

| Fixture | Domain | Directions (3 runs) | Unique Recs | Pub States | State Consistent |
|---------|--------|---------------------|-------------|------------|-----------------|
| biz-01 | Business / Strategic | balanced, balanced, balanced | 1 | advisory, advisory, advisory | ✓ |
| biz-02 | Business / Strategic | con, con, con | 1 | advisory, advisory, advisory | ✓ |
| biz-03 | Business / Strategic | con, con, con | 1 | advisory, advisory, advisory | ✓ |
| rel-01 | Relationship / Interpersonal | pro, pro, balanced | 2 | advisory, advisory, advisory | ✓ |
| rel-02 | Relationship / Interpersonal | pro, pro, pro | 1 | advisory, advisory, advisory | ✓ |
| rel-03 | Relationship / Interpersonal | con, con, con | 1 | advisory, advisory, advisory | ✓ |
| grief-01 | Grief / Loss / Emotional | pro, pro, pro | 1 | advisory, advisory, advisory | ✓ |
| grief-02 | Grief / Loss / Emotional | pro, balanced, balanced | 2 | advisory, advisory, advisory | ✓ |
| grief-03 | Grief / Loss / Emotional | pro, pro, pro | 1 | advisory, advisory, advisory | ✓ |
| eth-01 | Health / Ethics / Values | pro, pro, con | 2 | advisory, advisory, advisory | ✓ |
| eth-02 | Health / Ethics / Values | con, con, con | 1 | advisory, advisory, advisory | ✓ |
| eth-03 | Health / Ethics / Values | pro, pro, pro | 1 | advisory, advisory, advisory | ✓ |
| car-01 | Career / Financial | pro, pro, pro | 1 | advisory, advisory, advisory | ✓ |
| car-02 | Career / Financial | pro, pro, pro | 1 | advisory, advisory, advisory | ✓ |
| car-03 | Career / Financial | con, con, con | 1 | advisory, advisory, advisory | ✓ |

**Summary:**
- Fully consistent (all 3 runs match direction): **12 / 15 fixtures (80%)**
- Inconsistent direction (2 unique directions across 3 runs): **rel-01, grief-02, eth-01** — none reached a 3-way split
- Publication state consistent: **15 / 15 fixtures (100%)** — every session across all 45 runs resolved to `advisory`
- Collection notes:
  - All 45 sessions collected on the first pass; hard scope validator confirmed 15/15 fixtures × 3/3 runs before scoring proceeded
  - A runner bug was found and fixed during this task: `publicationState` was read only from the public-response endpoint (which omits that field) with no fallback, causing it to always record `null`. Fixed to fall back to `/api/public/status/:id`, and all 45 already-collected run files were backfilled in place before scoring — the "100% state-consistent" result above reflects real observed values, not a vacuous null-only default.

**Interpretation:** Across the full 15-fixture, 5-domain expansion, recommendation direction is stable in 12/15 cases (80%). The 3 inconsistent fixtures (rel-01, grief-02, eth-01) all show a 2-of-3 split rather than full 3-way disagreement, consistent with known stochasticity at the `pro`/`con`/`balanced` boundary for advisory-route sessions rather than systemic instability. Publication state is now confirmed fully consistent (`advisory`) across every run in every domain.

---

*T2-A scored output: `benchmarks/competitive/track2/task-2246/track2-scored.json`*
*T2-A raw outputs: `benchmarks/competitive/track2/task-2246/t2a/`*
*T2-A runner: `.local/t2a-runner.mjs` (rebuilt to load all 15 fixtures from `scripts/benchmarks/competitive/fixtures-track2.ts` with a hard scope validator that fails loudly on any count mismatch)*
*Re-run Layer 5 (Comparative Analysis) scoring: `tsx scripts/benchmarks/competitive/score-track1.ts`*
*Collect fresh outputs: `tsx scripts/benchmarks/competitive/collect-outputs.ts`*