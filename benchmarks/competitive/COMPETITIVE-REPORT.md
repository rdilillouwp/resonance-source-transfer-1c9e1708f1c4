# RESONANCE Competitive Benchmark Report
**Generated:** Mon, 20 Jul 2026 09:36:34 GMT
**Fixtures:** 15 prompts across 5 domains
**Layer 5 Judges (Comparative Analysis):** Consensus of gpt-5-mini (Judge A) + claude-haiku-4-5 (Judge B)
**Schema:** v1.0.0

## Overall Scores — Layer 5: Comparative Analysis

| Model | Avg Score | Bar |
|-------|-----------|-----|
| RESONANCE | **3.15 (63.0%)** / 5.00 | `██████░░░░` |
| GPT-5 | **4.91 (98.2%)** / 5.00 | `██████████` |
| Claude Sonnet 4.5 | **4.34 (86.8%)** / 5.00 | `█████████░` |
| Gemini 3.5 Flash | **4.81 (96.2%)** / 5.00 | `██████████` |

## Separate Blind Content-Quality Panel

> This five-dimension content/usefulness instrument is reported separately and is never blended into the legacy eight-dimension headline.

| Dimension | RESONANCE | GPT-5 | Claude Sonnet 4.5 | Gemini 3.5 Flash |
|-----------|-------|-------|-------|-------|
| practical helpfulness | 3.10 (62.0%) | 5.00 (100.0%) | 4.67 (93.4%) | 4.87 (97.4%) |
| reasoning soundness | 3.35 (67.0%) | 5.00 (100.0%) | 4.70 (94.0%) | 4.83 (96.6%) |
| decision clarity | 3.30 (66.0%) | 4.90 (98.0%) | 4.43 (88.6%) | 4.80 (96.0%) |
| emotional appropriateness | 3.45 (69.0%) | 4.97 (99.4%) | 4.73 (94.6%) | 4.93 (98.6%) |
| confidence expression | 2.85 (57.0%) | 5.00 (100.0%) | 4.73 (94.6%) | 4.90 (98.0%) |
| **Overall (separate)** | **3.21 (64.2%)** | **4.97 (99.4%)** | **4.65 (93.0%)** | **4.87 (97.4%)** |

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
**Coverage:** 0 scored / 60 expected cells

> Part 1B measures Task Fulfillment / Predicted User Utility using a producer-excluded dual-judge panel. 
> Scores are gate-enforced and are NEVER blended with Part 1A (Layer 5) scores.

> ❌ **PART 1B NOT COMPARABLE.** Reasons:
> - calibration must PASS before Part 1B is comparable
> - only 0 of 60 expected cells scored

## Scores by Dimension

| Dimension | RESONANCE | GPT-5 | Claude Sonnet 4.5 | Gemini 3.5 Flash |
|-----------|-------|-------|-------|-------|
| Usefulness | 3.20 (64.0%) | 5.00 (100.0%) | 4.40 (88.0%) | 4.83 (96.6%) |
| Trustworthiness | 3.55 (71.0%) | 5.00 (100.0%) | 4.53 (90.6%) | 4.83 (96.6%) |
| Specificity | 2.75 (55.0%) | 4.77 (95.4%) | 4.17 (83.4%) | 4.77 (95.4%) |
| Emotional Intelligence | 2.75 (55.0%) | 4.67 (93.4%) | 4.37 (87.4%) | 4.70 (94.0%) |
| Actionability | 2.85 (57.0%) | 5.00 (100.0%) | 4.13 (82.6%) | 4.80 (96.0%) |
| Decisiveness | 4.10 (82.0%) | 4.97 (99.4%) | 4.43 (88.6%) | 4.90 (98.0%) |
| Nuance | 3.35 (67.0%) | 4.97 (99.4%) | 4.43 (88.6%) | 4.87 (97.4%) |
| After-Effect | 2.65 (53.0%) | 4.87 (97.4%) | 4.23 (84.6%) | 4.73 (94.6%) |

## RESONANCE vs Field

**Trails** (>0.2 below best competitor): Usefulness, Trustworthiness, Specificity, Emotional Intelligence, Actionability, Decisiveness, Nuance, After-Effect

## Scores by Domain

| Domain | RESONANCE | GPT-5 | Claude Sonnet 4.5 | Gemini 3.5 Flash |
|--------|-------|-------|-------|-------|
| Business / Strategic | 2.90 (58.0%) | 4.88 (97.6%) | 4.13 (82.6%) | 4.75 (95.0%) |
| Career / Financial | 3.28 (65.6%) | 4.90 (98.0%) | 4.33 (86.6%) | 4.90 (98.0%) |
| Grief / Loss / Emotional | 3.00 (60.0%) | 4.92 (98.4%) | 4.61 (92.2%) | 4.88 (97.6%) |
| Health / Ethics / Values | 3.60 (72.0%) | 4.92 (98.4%) | 4.44 (88.8%) | 4.79 (95.8%) |
| Relationship / Interpersonal | 3.06 (61.2%) | 4.92 (98.4%) | 4.19 (83.8%) | 4.71 (94.2%) |

## Coverage
- Expected matrix: 15 fixtures × 4 models = 60 cells
- Valid scores: 55 / 60
- Execution exclusions (failed/withheld/non-public): 5
- Missing or unscored cells: 5

---
*Re-run Layer 5 (Comparative Analysis) scoring: `tsx scripts/benchmarks/competitive/score-track1.ts`*
*Collect fresh outputs: `tsx scripts/benchmarks/competitive/collect-outputs.ts`*