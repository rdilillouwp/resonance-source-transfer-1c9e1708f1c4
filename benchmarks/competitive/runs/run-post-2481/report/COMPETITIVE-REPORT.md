# RESONANCE Competitive Benchmark Report
**Generated:** Sat, 25 Jul 2026 14:29:19 GMT
**Fixtures:** 7 prompts across 3 domains
**Layer 5 Judges (Comparative Analysis):** Consensus of gpt-5-mini (Judge A) + claude-haiku-4-5 (Judge B)
**Schema:** v1.0.0

> **ℹ️ SUPPLEMENTAL RUN** (run_state_tag: `supplemental`)
> Scored against a subset of fixtures by design. Not a full benchmark run.

## Overall Scores — Layer 5: Comparative Analysis

| Model | Avg Score (own fixtures) | n | Bar |
|-------|--------------------------|---|-----|
| RESONANCE | **3.40 (68.0%)** / 5.00 | 7/7 | `███████░░░` |
| GPT-5 | **4.89 (97.8%)** / 5.00 | 7/7 | `██████████` |
| Claude Sonnet 4.5 | **4.38 (87.6%)** / 5.00 | 7/7 | `█████████░` |

## Separate Blind Content-Quality Panel

> This five-dimension content/usefulness instrument is reported separately and is never blended into the legacy eight-dimension headline.

| Dimension | RESONANCE | GPT-5 | Claude Sonnet 4.5 |
|-----------|-------|-------|-------|
| practical helpfulness | 3.43 (68.6%) | 5.00 (100.0%) | 4.64 (92.8%) |
| reasoning soundness | 3.57 (71.4%) | 5.00 (100.0%) | 4.71 (94.2%) |
| decision clarity | 3.71 (74.2%) | 4.93 (98.6%) | 4.43 (88.6%) |
| emotional appropriateness | 3.50 (70.0%) | 5.00 (100.0%) | 4.71 (94.2%) |
| confidence expression | 3.29 (65.8%) | 5.00 (100.0%) | 4.79 (95.8%) |
| **Overall (separate)** | **3.50 (70.0%)** | **4.99 (99.8%)** | **4.66 (93.2%)** |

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
**Run scope:** `supplemental`  |  **Publishable:** ❌ NO
**Calibration:** FAILED (v1.0.0)
**Coverage:** 0 scored / 21 expected cells

> Part 1B measures Task Fulfillment / Predicted User Utility using a producer-excluded dual-judge panel. 
> Scores are gate-enforced and are NEVER blended with Part 1A (Layer 5) scores.

> ❌ **PART 1B NOT COMPARABLE.** Reasons:
> - calibration must PASS before Part 1B is comparable
> - only 0 of 21 expected cells scored

## Scores by Dimension

| Dimension | RESONANCE | GPT-5 | Claude Sonnet 4.5 |
|-----------|-------|-------|-------|
| Usefulness | 3.57 (71.4%) | 4.93 (98.6%) | 4.36 (87.2%) |
| Trustworthiness | 3.64 (72.8%) | 5.00 (100.0%) | 4.57 (91.4%) |
| Specificity | 3.00 (60.0%) | 4.57 (91.4%) | 4.14 (82.8%) |
| Emotional Intelligence | 3.00 (60.0%) | 4.86 (97.2%) | 4.57 (91.4%) |
| Actionability | 3.00 (60.0%) | 5.00 (100.0%) | 4.29 (85.8%) |
| Decisiveness | 4.36 (87.2%) | 4.86 (97.2%) | 4.29 (85.8%) |
| Nuance | 3.64 (72.8%) | 5.00 (100.0%) | 4.57 (91.4%) |
| After-Effect | 3.00 (60.0%) | 4.86 (97.2%) | 4.29 (85.8%) |

## RESONANCE vs Field

**Trails** (>0.2 below best competitor): Usefulness, Trustworthiness, Specificity, Emotional Intelligence, Actionability, Decisiveness, Nuance, After-Effect

## Scores by Domain

| Domain | RESONANCE | GPT-5 | Claude Sonnet 4.5 |
|--------|-------|-------|-------|
| Career / Financial | 3.19 (63.8%) | 4.85 (97.0%) | 4.40 (88.0%) |
| Health / Ethics / Values | 4.07 (81.4%) | 4.97 (99.4%) | 4.47 (89.4%) |
| Relationship / Interpersonal | 3.11 (62.2%) | 4.86 (97.2%) | 4.31 (86.2%) |

## Coverage
- Expected matrix: 7 fixtures × 3 models = 21 cells
- Valid scores: 21 / 21

---
*Re-run Layer 5 (Comparative Analysis) scoring: `tsx scripts/benchmarks/competitive/score-track1.ts`*
*Collect fresh outputs: `tsx scripts/benchmarks/competitive/collect-outputs.ts`*