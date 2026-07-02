# RESONANCE Competitive Benchmark Report
**Generated:** Thu, 02 Jul 2026 (T1 07:14 UTC; T2-A completed 09:22 UTC)
**Fixtures:** 7 prompts (Track 1) + 5 fixture families × 3 runs (T2-A)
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

**Method:** Each fixture prompt submitted 3× (or 2× where 1 run genuinely failed); a GPT-5-mini classifier labels each response `pro`, `con`, or `balanced`; fixture is fully consistent when all scoreable runs match.

**Sessions collected:** 14 / 15 (rel-01 run-2 genuinely failed after 2 salvage attempts — excluded from scoring)

| Fixture | Domain | Runs | Directions | Unique | Fully Consistent |
|---------|--------|------|------------|--------|-----------------|
| biz-03 | Business / Strategic | 3 | pro, pro, con | 2 | ✗ (majority: pro) |
| rel-01 | Relationship | 2 | balanced, pro | 2 | ✗ (no majority) |
| rel-02 | Relationship | 3 | con, con, pro | 2 | ✗ (majority: con) |
| grief-01 | Grief / Loss | 3 | pro, pro, pro | 1 | ✓ |
| grief-03 | Grief / Loss | 3 | pro, pro, pro | 1 | ✓ |

**Summary:**
- Fully consistent (all runs match): **2 / 5 fixtures (40%)**
- Majority consistent (≥ 2/3 runs match): **4 / 5 fixtures (80%)** — rel-01 excluded (only 2 runs, split)
- Publication states: all `null` across all 14 sessions (advisory route, no pub-state stamped)
- Collection notes:
  - rel-01 run-2: genuinely failed (two salvage attempts exhausted) — 2-run fixture only
  - grief-01 run-2: short output (1327 chars) — accepted above throttle threshold
  - Multiple grief sessions required throttle-envelope salvage before producing real output

**Interpretation:** Grief-domain fixtures (grief-01, grief-03) show perfect direction stability. Decision-domain (biz-03, rel-02) and mixed (rel-01) show cross-run variance at the `pro`/`con` boundary — consistent with known stochasticity in the publication gate and route-family locking for advisory sessions. The 40% fully-consistent rate is below target; the 80% majority-consistent rate is acceptable for advisory-route sessions where a clear directional lean is present in 4/5 cases.

---

*T2-A scored output: `benchmarks/competitive/track2/task-2236/track2-scored.json`*
*T2-A raw outputs: `benchmarks/competitive/track2/task-2236/t2a/`*
*Re-run Layer 5 (Comparative Analysis) scoring: `tsx scripts/benchmarks/competitive/score-track1.ts`*
*Collect fresh outputs: `tsx scripts/benchmarks/competitive/collect-outputs.ts`*