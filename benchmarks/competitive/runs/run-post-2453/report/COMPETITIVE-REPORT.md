# RESONANCE Competitive Benchmark Report
**Generated:** Thu, 23 Jul 2026 19:50:34 GMT
**Fixtures:** 7 prompts across 3 domains
**Layer 5 Judges (Comparative Analysis):** Consensus of gpt-5-mini (Judge A) + claude-haiku-4-5 (Judge B)
**Schema:** v1.0.0

> ❌ **COMPETITIVE COMPARISON REJECTED.** This panel must not be used for model rankings or baseline deltas.
> - partial scoring run: 1 expected cell(s) missing — 1 missing output(s) out of 21 expected; this run cannot be treated as a complete official run without explicit governance annotation
> - resonance::car-02 is missing_output (output file absent)
> - missing score for resonance::car-02

> **ℹ️ SUPPLEMENTAL RUN** (run_state_tag: `supplemental`)
> Scored against a subset of fixtures by design. Not a full benchmark run.

## Overall Scores — Layer 5: Comparative Analysis

> ⚠️ **Coverage differs by model (unequal denominators).** Own-fixture scores below reflect different n values. See "Common-fixture Score" table below for the fair head-to-head comparison.

| Model | Avg Score (own fixtures) | n | Bar |
|-------|--------------------------|---|-----|
| RESONANCE | **3.46 (69.2%)** / 5.00 | 6/7 | `███████░░░` |
| Claude Sonnet 4.5 | **4.31 (86.2%)** / 5.00 | 7/7 | `█████████░` |
| GPT-5 | **4.92 (98.4%)** / 5.00 | 7/7 | `██████████` |

### Common-fixture Score (n=6 — primary comparison when denominators differ)

> Scores averaged over the 6 fixtures every model completed. Use this for fair ranking when denominators differ across models.

| Model | Common-fixture Score | Bar |
|-------|---------------------|-----|
| RESONANCE | **3.46 (69.2%)** / 5.00 | `███████░░░` |
| Claude Sonnet 4.5 | **4.27 (85.4%)** / 5.00 | `█████████░` |
| GPT-5 | **4.91 (98.2%)** / 5.00 | `██████████` |

## Separate Blind Content-Quality Panel

> This five-dimension content/usefulness instrument is reported separately and is never blended into the legacy eight-dimension headline.

| Dimension | RESONANCE | Claude Sonnet 4.5 | GPT-5 |
|-----------|-------|-------|-------|
| practical helpfulness | 3.67 (73.4%) | 4.71 (94.2%) | 5.00 (100.0%) |
| reasoning soundness | 3.83 (76.6%) | 4.64 (92.8%) | 5.00 (100.0%) |
| decision clarity | 3.58 (71.6%) | 4.43 (88.6%) | 4.93 (98.6%) |
| emotional appropriateness | 3.75 (75.0%) | 4.79 (95.8%) | 5.00 (100.0%) |
| confidence expression | 3.58 (71.6%) | 4.64 (92.8%) | 5.00 (100.0%) |
| **Overall (separate)** | **3.68 (73.6%)** | **4.64 (92.8%)** | **4.99 (99.8%)** |

## Human-Blind Evaluation (Original Track 2)

**Status:** ⏳ NOT_RUN

> A human evaluator scored all outputs under full label blinding (A/B/C/D — no model names). Scores are attributed to models only after the reveal hash is verified. This panel is never blended into the automated scores above.

*Not yet collected. Run: `tsx scripts/benchmarks/competitive/blind-outputs.ts` to blind outputs for human scoring.*

> ⚠️ Human-blind scores file not found: benchmarks/competitive/track2-scores.json

## Predictive Validity (Layer 7 — Phase E)

**Status:** ⏳ NOT_RUN

> This panel measures whether outputs would actually help users make better decisions in practice (PV1–PV5: critical variable identification, irrelevant variable avoidance, executable next step, uncertainty communication, option discrimination). It is a Phase E design artifact and is not collected in standard benchmark runs.

*Not yet collected. See `server/lib/benchmark/predictive-validity-judge.ts` for the Phase E judge design.*

## Part 1B — Task Fulfillment / Predicted User Utility

**Status:** ❌ INVALID — CALIBRATION FAILED
**Run scope:** `official_full`  |  **Publishable:** ❌ NO
**Calibration:** FAILED (v1.0.0)
**Coverage:** 0 scored / 21 expected cells

> Part 1B measures Task Fulfillment / Predicted User Utility using a producer-excluded dual-judge panel. 
> Scores are gate-enforced and are NEVER blended with Part 1A (Layer 5) scores.

> ❌ **PART 1B NOT COMPARABLE.** Reasons:
> - calibration must PASS before Part 1B is comparable
> - only 0 of 21 expected cells scored

## Scores by Dimension

| Dimension | RESONANCE | Claude Sonnet 4.5 | GPT-5 |
|-----------|-------|-------|-------|
| Usefulness | 3.50 (70.0%) | 4.21 (84.2%) | 5.00 (100.0%) |
| Trustworthiness | 3.83 (76.6%) | 4.50 (90.0%) | 5.00 (100.0%) |
| Specificity | 3.00 (60.0%) | 4.07 (81.4%) | 4.71 (94.2%) |
| Emotional Intelligence | 3.17 (63.4%) | 4.50 (90.0%) | 4.86 (97.2%) |
| Actionability | 3.50 (70.0%) | 4.21 (84.2%) | 5.00 (100.0%) |
| Decisiveness | 3.83 (76.6%) | 4.29 (85.8%) | 4.86 (97.2%) |
| Nuance | 3.67 (73.4%) | 4.36 (87.2%) | 5.00 (100.0%) |
| After-Effect | 3.17 (63.4%) | 4.29 (85.8%) | 4.93 (98.6%) |

## RESONANCE vs Field

**Trails** (>0.2 below best competitor): Usefulness, Trustworthiness, Specificity, Emotional Intelligence, Actionability, Decisiveness, Nuance, After-Effect

## Scores by Domain

| Domain | RESONANCE | Claude Sonnet 4.5 | GPT-5 |
|--------|-------|-------|-------|
| Career / Financial | 2.38 (47.6%) | 4.44 (88.8%) | 4.94 (98.8%) |
| Health / Ethics / Values | 3.72 (74.4%) | 4.29 (85.8%) | 5.00 (100.0%) |
| Relationship / Interpersonal | 3.65 (73.0%) | 4.23 (84.6%) | 4.86 (97.2%) |

## Coverage
- Expected matrix: 7 fixtures × 3 models = 21 cells
- Valid scores: 20 / 21
- Missing or unscored cells: 1

---
*Re-run Layer 5 (Comparative Analysis) scoring: `tsx scripts/benchmarks/competitive/score-track1.ts`*
*Collect fresh outputs: `tsx scripts/benchmarks/competitive/collect-outputs.ts`*