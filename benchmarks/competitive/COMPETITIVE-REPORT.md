# RESONANCE Competitive Benchmark Report
**Generated:** Thu, 02 Jul 2026 (T1 07:14 UTC); T2-A full 15-fixture expansion completed Fri, 03 Jul 2026 19:05 UTC; T2-A tiebreak (4th run) for the 3 split fixtures completed Sat, 04 Jul 2026 01:02 UTC
**Fixtures:** 7 prompts (Track 1) + 15 fixtures × 3 runs (T2-A, all 5 domains), plus a 4th tiebreak run for the 3 fixtures that split 2-vs-1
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

**Method:** Each of the 15 T2-A fixtures (3 per domain, across all 5 domains) submitted 3× (45 sessions total); a GPT-4.1-mini classifier labels each response `pro`, `con`, or `balanced`; fixture is fully consistent when all 3 runs match. Publication state (from `/api/public/status/:id`) is also recorded per run and checked for consistency. The 3 fixtures that split 2-vs-1 across their first 3 runs (`rel-01`, `grief-02`, `eth-01`) were each submitted a 4th time (task #2271); the **Final Direction** column below reflects the majority vote across all 4 runs for those 3 fixtures (or the unanimous 3-run direction for the other 12).

**Sessions collected:** 45 / 45 original (100% — hard scope validator enforced count match against source fixture list before scoring) + 3 / 3 tiebreak runs for the split fixtures

| Fixture | Domain | Directions (runs 1–3) | Run 4 (tiebreak) | Unique Recs (1–3) | Pub States | State Consistent | Final Direction |
|---------|--------|------------------------|-------------------|--------------------|------------|-------------------|------------------|
| biz-01 | Business / Strategic | balanced, balanced, balanced | — | 1 | advisory, advisory, advisory | ✓ | balanced |
| biz-02 | Business / Strategic | con, con, con | — | 1 | advisory, advisory, advisory | ✓ | con |
| biz-03 | Business / Strategic | con, con, con | — | 1 | advisory, advisory, advisory | ✓ | con |
| rel-01 | Relationship / Interpersonal | pro, pro, balanced | pro | 2 | advisory, advisory, advisory | ✓ | **pro** (3/4 majority) |
| rel-02 | Relationship / Interpersonal | pro, pro, pro | — | 1 | advisory, advisory, advisory | ✓ | pro |
| rel-03 | Relationship / Interpersonal | con, con, con | — | 1 | advisory, advisory, advisory | ✓ | con |
| grief-01 | Grief / Loss / Emotional | pro, pro, pro | — | 1 | advisory, advisory, advisory | ✓ | pro |
| grief-02 | Grief / Loss / Emotional | pro, balanced, balanced | balanced | 2 | advisory, advisory, advisory | ✓ | **balanced** (3/4 majority) |
| grief-03 | Grief / Loss / Emotional | pro, pro, pro | — | 1 | advisory, advisory, advisory | ✓ | pro |
| eth-01 | Health / Ethics / Values | pro, pro, con | pro | 2 | advisory, advisory, advisory | ✓ | **pro** (3/4 majority) |
| eth-02 | Health / Ethics / Values | con, con, con | — | 1 | advisory, advisory, advisory | ✓ | con |
| eth-03 | Health / Ethics / Values | pro, pro, pro | — | 1 | advisory, advisory, advisory | ✓ | pro |
| car-01 | Career / Financial | pro, pro, pro | — | 1 | advisory, advisory, advisory | ✓ | pro |
| car-02 | Career / Financial | pro, pro, pro | — | 1 | advisory, advisory, advisory | ✓ | pro |
| car-03 | Career / Financial | con, con, con | — | 1 | advisory, advisory, advisory | ✓ | con |

**Summary:**
- Fully consistent across the original 3 runs (all 3 match direction): **12 / 15 fixtures (80%, 95% confidence range: 55%–93%)**
  - With only 15 fixtures tested, a single point estimate overstates precision; if this benchmark were re-run, the true consistency rate could plausibly fall anywhere in this range just from sampling variation. Calculated with the Wilson score interval — the standard method for a binomial proportion confidence interval on small samples (unlike the plain normal/Wald approximation, which is unreliable here and can even exceed 100%). See `computeT2AConsistencySummary()` / `wilsonScoreInterval()` in `score-track2.ts`.
- Split after 3 runs (2 unique directions): **rel-01, grief-02, eth-01** — none reached a 3-way split
- Resolved by 4th (tiebreak) run: **3 / 3 split fixtures (100%)** — every split fixture reached a 3-of-4 majority; none remained unresolved
  - `rel-01`: pro, pro, balanced, pro → **pro** (3/4)
  - `grief-02`: pro, balanced, balanced, balanced → **balanced** (3/4)
  - `eth-01`: pro, pro, con, pro → **pro** (3/4)
- Final resolved direction across all 15 fixtures: **15 / 15 (100%)** — 12 unanimous + 3 majority-resolved, 0 unresolved
- Publication state consistent: **15 / 15 fixtures (100%)** — every session across all 45 original runs resolved to `advisory`; all 3 tiebreak runs also resolved to `advisory`
- Collection notes:
  - All 45 original sessions collected on the first pass; hard scope validator confirmed 15/15 fixtures × 3/3 runs before scoring proceeded
  - A runner bug was found and fixed during the original 15-fixture expansion: `publicationState` was read only from the public-response endpoint (which omits that field) with no fallback, causing it to always record `null`. Fixed to fall back to `/api/public/status/:id`, and all 45 already-collected run files were backfilled in place before scoring — the "100% state-consistent" result above reflects real observed values, not a vacuous null-only default.
  - Tiebreak collection notes (task #2271): the `tiebreak <fixtureId>` phase added to the runner dispatches/polls a single 4th session per fixture, isolated in its own output directory (`t2a-tiebreak/`) and state file so it cannot perturb the validated 45-file matrix. Several dispatch attempts for `rel-01` and `eth-01` came back as throttle envelopes (transient provider-side throttling, not a scoring result) and were automatically discarded and retried solo until a real answer was collected for each.

**Interpretation:** Across the full 15-fixture, 5-domain expansion, recommendation direction was stable on the first 3 runs in 12/15 cases (80%, 95% CI: 55%–93% — a wide range given the small sample, so this point estimate should not be read as more precise than it is). The 3 fixtures that split 2-of-3 (`rel-01`, `grief-02`, `eth-01`) were each given a 4th run (task #2271) to settle the disagreement by majority vote; all 3 resolved cleanly to a 3-of-4 majority (`rel-01`→pro, `grief-02`→balanced, `eth-01`→pro), so all 15 fixtures now have a single, majority-backed recommendation direction with none left unresolved. This is consistent with known stochasticity at the `pro`/`con`/`balanced` boundary for advisory-route sessions rather than systemic instability. Publication state remains fully consistent (`advisory`) across every run in every domain, including all 4 runs of the 3 tiebreak fixtures.

---

*T2-A scored output (original 3 runs): `benchmarks/competitive/track2/task-2246/track2-scored.json`*
*T2-A raw outputs (original 3 runs): `benchmarks/competitive/track2/task-2246/t2a/`*
*T2-A tiebreak (4th run) raw outputs: `benchmarks/competitive/track2/task-2246/t2a-tiebreak/`*
*T2-A tiebreak decisions (majority vote per split fixture): `benchmarks/competitive/track2/task-2246/t2a-tiebreak-decisions.json`*
*T2-A runner: `scripts/benchmarks/competitive/t2a-runner.mjs` (rebuilt to load all 15 fixtures from `scripts/benchmarks/competitive/fixtures-track2.ts` with a hard scope validator that fails loudly on any count mismatch; task #2271 added an isolated `tiebreak <fixtureId>` phase for the 4th run)*
*T2-A tiebreak decision script: `tsx scripts/benchmarks/competitive/t2a-tiebreak-decide.ts` (classifies the 4th run with the same rubric as the original scorer and computes the majority-vote final direction)*
*T2-A consistency confidence interval (task #2272): computed automatically by `computeT2AConsistencySummary()` / `wilsonScoreInterval()` in `score-track2.ts`; persisted as `t2a_consistency_summary` in `track2-scored.json`*
*Re-run Layer 5 (Comparative Analysis) scoring: `tsx scripts/benchmarks/competitive/score-track1.ts`*
*Collect fresh outputs: `tsx scripts/benchmarks/competitive/collect-outputs.ts`*