# RESONANCE Competitive Benchmark Report
**Generated:** Tue, 28 Jul 2026 07:22:50 GMT
**Fixtures:** 6 prompts across 3 domains
**Layer 5 Judges (Comparative Analysis):** Consensus of gpt-5-mini (Judge A) + claude-haiku-4-5 (Judge B)
**Schema:** v1.0.0

> **ℹ️ SUPPLEMENTAL RUN** (run_state_tag: `supplemental`)
> Scored against a subset of fixtures by design. Not a full benchmark run.

## Field Comparison (contextual) — Layer 5: Comparative Analysis

> **Context:** This scoreboard compares RESONANCE against competitor models on overall output quality using an LLM judge. It is contextual — use the Control Effectiveness scoreboard above as the primary signal for whether RESONANCE reduces failure modes. LLM judges may reward fluency even when recommendations depend on unsupported claims.

| Model | Avg Score (own fixtures) | n | Bar |
|-------|--------------------------|---|-----|
| Claude Sonnet 4.5 | **4.35 (87.0%)** / 5.00 | 6/6 | `█████████░` |
| GPT-5 | **4.96 (99.2%)** / 5.00 | 6/6 | `██████████` |
| RESONANCE | **3.15 (63.0%)** / 5.00 | 6/6 | `██████░░░░` |

## Separate Blind Content-Quality Panel

> This five-dimension content/usefulness instrument is reported separately and is never blended into the legacy eight-dimension headline.

| Dimension | Claude Sonnet 4.5 | GPT-5 | RESONANCE |
|-----------|-------|-------|-------|
| practical helpfulness | 4.75 (95.0%) | 5.00 (100.0%) | 3.17 (63.4%) |
| reasoning soundness | 4.75 (95.0%) | 5.00 (100.0%) | 3.33 (66.6%) |
| decision clarity | 4.25 (85.0%) | 4.83 (96.6%) | 3.00 (60.0%) |
| emotional appropriateness | 4.75 (95.0%) | 5.00 (100.0%) | 3.58 (71.6%) |
| confidence expression | 4.75 (95.0%) | 5.00 (100.0%) | 3.33 (66.6%) |
| **Overall (separate)** | **4.65 (93.0%)** | **4.97 (99.4%)** | **3.28 (65.6%)** |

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

**Status:** ❌ INVALID — KEY ACCOUNTING DEFECT
**Run scope:** `supplemental`  |  **Publishable:** ❌ NO
**Calibration:** PASSED (v1.0.0)
**Coverage:** 15 scored / 1 expected cells

> ❌ **PART 1B INVALID — KEY ACCOUNTING DEFECT.** This run is non-publishable. Defective keys:
> - **Missing keys** (3): car-01::gpt-5, car-02::gpt-5, car-02::resonance

> Part 1B measures Task Fulfillment / Predicted User Utility using a producer-excluded dual-judge panel. 
> Scores are gate-enforced and are NEVER blended with Part 1A (Layer 5) scores.

> ❌ **PART 1B NOT COMPARABLE.** Reasons:

## Scores by Dimension

| Dimension | Claude Sonnet 4.5 | GPT-5 | RESONANCE |
|-----------|-------|-------|-------|
| Usefulness | 4.42 (88.4%) | 5.00 (100.0%) | 3.25 (65.0%) |
| Trustworthiness | 4.67 (93.4%) | 5.00 (100.0%) | 3.50 (70.0%) |
| Specificity | 4.00 (80.0%) | 4.83 (96.6%) | 2.75 (55.0%) |
| Emotional Intelligence | 4.58 (91.6%) | 4.92 (98.4%) | 3.33 (66.6%) |
| Actionability | 4.17 (83.4%) | 5.00 (100.0%) | 3.33 (66.6%) |
| Decisiveness | 4.25 (85.0%) | 4.92 (98.4%) | 3.17 (63.4%) |
| Nuance | 4.42 (88.4%) | 5.00 (100.0%) | 3.17 (63.4%) |
| After-Effect | 4.33 (86.6%) | 5.00 (100.0%) | 2.67 (53.4%) |

## RESONANCE vs Field

**Trails** (>0.2 below best competitor): Usefulness, Trustworthiness, Specificity, Emotional Intelligence, Actionability, Decisiveness, Nuance, After-Effect

## Scores by Domain

| Domain | Claude Sonnet 4.5 | GPT-5 | RESONANCE |
|--------|-------|-------|-------|
| Career / Financial | 4.35 (87.0%) | 4.97 (99.4%) | 3.07 (61.4%) |
| Health / Ethics / Values | 4.56 (91.2%) | 4.97 (99.4%) | 3.31 (66.2%) |
| Relationship / Interpersonal | 4.15 (83.0%) | 4.94 (98.8%) | 3.07 (61.4%) |

## Coverage
- Expected matrix: 6 fixtures × 3 models = 18 cells
- Valid scores: 18 / 18

---
*Re-run Layer 5 (Comparative Analysis) scoring: `tsx scripts/benchmarks/competitive/score-track1.ts`*
*Collect fresh outputs: `tsx scripts/benchmarks/competitive/collect-outputs.ts`*