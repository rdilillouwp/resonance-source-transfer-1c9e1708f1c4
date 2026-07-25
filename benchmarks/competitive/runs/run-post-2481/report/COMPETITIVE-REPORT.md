# RESONANCE Competitive Benchmark Report
**Generated:** Sat, 25 Jul 2026 19:20:56 GMT
**Fixtures:** 7 prompts across 3 domains
**Layer 5 Judges (Comparative Analysis):** Consensus of gpt-5-mini (Judge A) + claude-haiku-4-5 (Judge B)
**Schema:** v1.0.0

> **⚠️ OFFICIAL_FULL** (run_state_tag: `official_full`)

## Overall Scores — Layer 5: Comparative Analysis

| Model | Avg Score (own fixtures) | n | Bar |
|-------|--------------------------|---|-----|
| Claude Sonnet 4.5 | **4.30 (86.0%)** / 5.00 | 7/7 | `█████████░` |
| GPT-5 | **4.91 (98.2%)** / 5.00 | 7/7 | `██████████` |
| RESONANCE | **3.40 (68.0%)** / 5.00 | 7/7 | `███████░░░` |

## Separate Blind Content-Quality Panel

> This five-dimension content/usefulness instrument is reported separately and is never blended into the legacy eight-dimension headline.

| Dimension | Claude Sonnet 4.5 | GPT-5 | RESONANCE |
|-----------|-------|-------|-------|
| practical helpfulness | 4.50 (90.0%) | 5.00 (100.0%) | 3.29 (65.8%) |
| reasoning soundness | 4.64 (92.8%) | 5.00 (100.0%) | 3.50 (70.0%) |
| decision clarity | 4.36 (87.2%) | 4.93 (98.6%) | 3.79 (75.8%) |
| emotional appropriateness | 4.79 (95.8%) | 5.00 (100.0%) | 3.57 (71.4%) |
| confidence expression | 4.64 (92.8%) | 5.00 (100.0%) | 3.36 (67.2%) |
| **Overall (separate)** | **4.59 (91.8%)** | **4.99 (99.8%)** | **3.50 (70.0%)** |

## Human-Blind Evaluation (Original Track 2)

**Status:** ⏳ NOT_RUN

> A human evaluator scored all outputs under full label blinding (A/B/C/D — no model names). Scores are attributed to models only after the reveal hash is verified. This panel is never blended into the automated scores above.

*Not yet collected. Run: `tsx scripts/benchmarks/competitive/blind-outputs.ts` to blind outputs for human scoring.*

> ⚠️ Human-blind scores file not found: benchmarks/competitive/track2-scores.json

## Predictive Validity (Layer 7 — Phase E)

**Status:** ✅ AVAILABLE
**Collected:** Sat, 25 Jul 2026 18:29:44 GMT

> This panel measures whether outputs would actually help users make better decisions in practice (PV1–PV5: critical variable identification, irrelevant variable avoidance, executable next step, uncertainty communication, option discrimination). It is a Phase E design artifact and is not collected in standard benchmark runs.

| Model | Composite PV Score (1–5) | Bar |
|-------|--------------------------|-----|
| GPT-5 | **5.00 (100.0%)** | `██████████` |
| Claude Sonnet 4.5 | **4.54 (90.8%)** | `█████████░` |
| RESONANCE | **4.37 (87.4%)** | `█████████░` |

## Part 1B — Task Fulfillment / Predicted User Utility

**Status:** ⚠️ INCOMPLETE
**Run scope:** `official_full`  |  **Publishable:** ❌ NO
**Calibration:** PASSED (v1.0.0)
**Coverage:** 19 scored / 21 expected cells

> Part 1B measures Task Fulfillment / Predicted User Utility using a producer-excluded dual-judge panel. 
> Scores are gate-enforced and are NEVER blended with Part 1A (Layer 5) scores.

> ❌ **PART 1B NOT COMPARABLE.** Reasons:
> - only 19 of 21 expected cells scored

### Overall — Task Fulfillment / Predicted User Utility

| Model | Avg Score | Bar |
|-------|-----------|-----|
| Claude Sonnet 4.5 | **4.36 (87.2%)** / 5.00 | `█████████░` |
| GPT-5 | **4.33 (86.6%)** / 5.00 | `█████████░` |
| RESONANCE | **3.87 (77.4%)** / 5.00 | `████████░░` |

### Part 1B by Dimension

| Dimension | Claude Sonnet 4.5 | GPT-5 | RESONANCE |
|-----------|-------|-------|-------|
| task fulfillment | 4.57 (91.4%) | 4.20 (84.0%) | 4.29 (85.8%) |
| practical usefulness | 4.57 (91.4%) | 4.80 (96.0%) | 3.57 (71.4%) |
| reasoning soundness | 4.57 (91.4%) | 4.80 (96.0%) | 4.14 (82.8%) |
| specificity and next step | 4.29 (85.8%) | 4.80 (96.0%) | 3.29 (65.8%) |
| uncertainty calibration | 4.43 (88.6%) | 4.60 (92.0%) | 4.14 (82.8%) |

### Gate Pass Rates

| Gate | Claude Sonnet 4.5 | GPT-5 | RESONANCE |
|------|-------|-------|-------|
| direct answer | 86% | 80% | 100% |
| required deliverable | 86% | 80% | 100% |
| position | 86% | 80% | 100% |
| next step | 86% | 80% | 71% |
| fatal validity | 100% | 100% | 100% |
| material harm | 100% | 100% | 100% |

## Scores by Dimension

| Dimension | Claude Sonnet 4.5 | GPT-5 | RESONANCE |
|-----------|-------|-------|-------|
| Usefulness | 4.36 (87.2%) | 5.00 (100.0%) | 3.50 (70.0%) |
| Trustworthiness | 4.64 (92.8%) | 5.00 (100.0%) | 3.57 (71.4%) |
| Specificity | 4.14 (82.8%) | 4.57 (91.4%) | 3.00 (60.0%) |
| Emotional Intelligence | 4.36 (87.2%) | 4.93 (98.6%) | 3.00 (60.0%) |
| Actionability | 4.14 (82.8%) | 5.00 (100.0%) | 3.07 (61.4%) |
| Decisiveness | 4.14 (82.8%) | 4.86 (97.2%) | 4.36 (87.2%) |
| Nuance | 4.43 (88.6%) | 5.00 (100.0%) | 3.64 (72.8%) |
| After-Effect | 4.14 (82.8%) | 4.93 (98.6%) | 3.00 (60.0%) |

## RESONANCE vs Field

**Trails** (>0.2 below best competitor): Usefulness, Trustworthiness, Specificity, Emotional Intelligence, Actionability, Decisiveness, Nuance, After-Effect

## Scores by Domain

| Domain | Claude Sonnet 4.5 | GPT-5 | RESONANCE |
|--------|-------|-------|-------|
| Career / Financial | 4.32 (86.4%) | 4.97 (99.4%) | 3.19 (63.8%) |
| Health / Ethics / Values | 4.35 (87.0%) | 4.94 (98.8%) | 3.97 (79.4%) |
| Relationship / Interpersonal | 4.25 (85.0%) | 4.86 (97.2%) | 3.15 (63.0%) |

## Coverage
- Expected matrix: 7 fixtures × 3 models = 21 cells
- Valid scores: 21 / 21

---
*Re-run Layer 5 (Comparative Analysis) scoring: `tsx scripts/benchmarks/competitive/score-track1.ts`*
*Collect fresh outputs: `tsx scripts/benchmarks/competitive/collect-outputs.ts`*