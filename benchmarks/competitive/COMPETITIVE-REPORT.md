# RESONANCE Competitive Benchmark Report
**Generated:** Wed, 22 Jul 2026 19:03:05 GMT
**Fixtures:** 15 prompts across 5 domains
**Layer 5 Judges (Comparative Analysis):** Consensus of gpt-5-mini (Judge A) + claude-haiku-4-5 (Judge B)
**Schema:** v1.0.0

## Overall Scores — Layer 5: Comparative Analysis

> ⚠️ **Coverage differs by model (unequal denominators).** Own-fixture scores below reflect different n values. See "Common-fixture Score" table below for the fair head-to-head comparison.

| Model | Avg Score (own fixtures) | n | Bar |
|-------|--------------------------|---|-----|
| RESONANCE | **3.05 (61.0%)** / 5.00 | 9/15 | `██████░░░░` |
| Claude Sonnet 4.5 | **4.40 (88.0%)** / 5.00 | 15/15 | `█████████░` |
| GPT-5 | **4.91 (98.2%)** / 5.00 | 15/15 | `██████████` |

### Common-fixture Score (n=9 — primary comparison when denominators differ)

> Scores averaged over the 9 fixtures every model completed. Use this for fair ranking when denominators differ across models.

| Model | Common-fixture Score | Bar |
|-------|---------------------|-----|
| RESONANCE | **3.05 (61.0%)** / 5.00 | `██████░░░░` |
| Claude Sonnet 4.5 | **4.35 (87.0%)** / 5.00 | `█████████░` |
| GPT-5 | **4.87 (97.4%)** / 5.00 | `██████████` |

## Separate Blind Content-Quality Panel

> This five-dimension content/usefulness instrument is reported separately and is never blended into the legacy eight-dimension headline.

| Dimension | RESONANCE | Claude Sonnet 4.5 | GPT-5 |
|-----------|-------|-------|-------|
| practical helpfulness | 2.78 (55.6%) | 4.47 (89.4%) | 5.00 (100.0%) |
| reasoning soundness | 3.00 (60.0%) | 4.53 (90.6%) | 4.97 (99.4%) |
| decision clarity | 3.00 (60.0%) | 4.37 (87.4%) | 4.90 (98.0%) |
| emotional appropriateness | 3.06 (61.2%) | 4.77 (95.4%) | 4.97 (99.4%) |
| confidence expression | 2.61 (52.2%) | 4.57 (91.4%) | 5.00 (100.0%) |
| **Overall (separate)** | **2.89 (57.8%)** | **4.54 (90.8%)** | **4.97 (99.4%)** |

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
**Coverage:** 0 scored / 15 expected cells

> Part 1B measures Task Fulfillment / Predicted User Utility using a producer-excluded dual-judge panel. 
> Scores are gate-enforced and are NEVER blended with Part 1A (Layer 5) scores.

> ❌ **PART 1B NOT COMPARABLE.** Reasons:
> - calibration must PASS before Part 1B is comparable
> - only 0 of 15 expected cells scored

## Scores by Dimension

| Dimension | RESONANCE | Claude Sonnet 4.5 | GPT-5 |
|-----------|-------|-------|-------|
| Usefulness | 3.06 (61.2%) | 4.37 (87.4%) | 5.00 (100.0%) |
| Trustworthiness | 3.22 (64.4%) | 4.60 (92.0%) | 5.00 (100.0%) |
| Specificity | 2.72 (54.4%) | 4.17 (83.4%) | 4.77 (95.4%) |
| Emotional Intelligence | 2.89 (57.8%) | 4.40 (88.0%) | 4.67 (93.4%) |
| Actionability | 2.67 (53.4%) | 4.20 (84.0%) | 5.00 (100.0%) |
| Decisiveness | 3.89 (77.8%) | 4.60 (92.0%) | 4.97 (99.4%) |
| Nuance | 3.28 (65.6%) | 4.63 (92.6%) | 4.97 (99.4%) |
| After-Effect | 2.67 (53.4%) | 4.23 (84.6%) | 4.87 (97.4%) |

## RESONANCE vs Field

**Trails** (>0.2 below best competitor): Usefulness, Trustworthiness, Specificity, Emotional Intelligence, Actionability, Decisiveness, Nuance, After-Effect

## Scores by Domain

| Domain | RESONANCE | Claude Sonnet 4.5 | GPT-5 |
|--------|-------|-------|-------|
| Business / Strategic | 2.46 (49.2%) | 4.21 (84.2%) | 4.88 (97.6%) |
| Career / Financial | 3.13 (62.6%) | 4.38 (87.6%) | 4.87 (97.4%) |
| Grief / Loss / Emotional | 3.75 (75.0%) | 4.58 (91.6%) | 4.92 (98.4%) |
| Health / Ethics / Values | 3.53 (70.6%) | 4.60 (92.0%) | 4.96 (99.2%) |
| Relationship / Interpersonal | 3.00 (60.0%) | 4.23 (84.6%) | 4.90 (98.0%) |

## Coverage
- Expected matrix: 15 fixtures × 3 models = 45 cells
- Valid scores: 39 / 45
- Execution exclusions (failed/withheld/non-public): 6
- Missing or unscored cells: 6

---
*Re-run Layer 5 (Comparative Analysis) scoring: `tsx scripts/benchmarks/competitive/score-track1.ts`*
*Collect fresh outputs: `tsx scripts/benchmarks/competitive/collect-outputs.ts`*