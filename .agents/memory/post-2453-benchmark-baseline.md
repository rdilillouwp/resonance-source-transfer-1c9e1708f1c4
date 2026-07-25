---
name: Benchmark baseline scores (post-2453 / post-2481)
description: Track 1 Part 1A final scores for RESONANCE vs GPT-5 vs Claude-sonnet-4-5; post-2453 n=6 and post-2481 n=7 (complete).
---

## post-2481 Track 1 Part 1A Results (Jul 25, 2026) — COMPLETE RUN

**Fixtures:** rel-01, rel-02, rel-03, eth-02, eth-03, car-01, car-02 (7 total, all scored)
**RESONANCE sessions:** 33254–33262
**car-02 RESONANCE:** delivered (4137 chars, required 2 salvage attempts)
**Judges:** gpt-5-mini (A) + claude-haiku-4-5 (B), dual panel confirmed
**Part 1B:** calibration_failed throughout (claude-haiku-4-5 fabricates evidence — same pattern as post-2431 / post-2453)

### Overall Scores (n=7/7)

| Model | Score | % |
|-------|-------|---|
| RESONANCE | 3.40 / 5.00 | 68.0% |
| Claude Sonnet 4.5 | 4.38 / 5.00 | 87.6% |
| GPT-5 | 4.89 / 5.00 | 97.8% |

### By Domain

| Domain | RESONANCE | Claude | GPT-5 |
|--------|-----------|--------|-------|
| Health/Ethics/Values | 4.07 | 4.47 | 4.97 |
| Career/Financial | 3.19 | 4.40 | 4.85 |
| Relationship/Interpersonal | 3.11 | 4.31 | 4.86 |

### By Dimension (RESONANCE post-2481)

| Dimension | RESONANCE | GPT-5 | Claude |
|-----------|-------|-------|-------|
| Decisiveness | 4.36 (87%) | 4.86 | 4.29 |
| Trustworthiness | 3.64 (73%) | 5.00 | 4.57 |
| Nuance | 3.64 (73%) | 5.00 | 4.57 |
| Usefulness | 3.57 (71%) | 4.93 | 4.36 |
| Specificity | 3.00 (60%) | 4.57 | 4.14 |
| Emotional Intelligence | 3.00 (60%) | 4.86 | 4.57 |
| Actionability | 3.00 (60%) | 5.00 | 4.29 |
| After-Effect | 3.00 (60%) | 4.86 | 4.29 |

### Content-Quality Panel (separate, not blended)

| | RESONANCE | GPT-5 | Claude |
|---|-------|-------|-------|
| Overall | 3.50 (70%) | 4.99 (100%) | 4.66 (93%) |

### Part 1B Results (Task Fulfillment / Predicted User Utility) — 19/21 cells

| Model | Score | % |
|-------|-------|---|
| Claude Sonnet 4.5 | 4.36 | 87.2% |
| GPT-5 | 4.33 | 86.6% |
| RESONANCE | 3.87 | 77.4% |

- 2/21 cells unscored: gpt-5 × car-01 (Anthropic returns malformed JSON, both models) and gpt-5 × car-02 (persistent fabricated evidence for specificity_and_next_step_evidence)
- Judge panel for openai-producer cells: Anthropic (A) + Google (B); Gemini ALL models deprecated/unavailable; single-judge fallback mirrors Anthropic as both judges
- Judge panel for anthropic-producer cells: OpenAI (A) + Google (B); gpt-5-mini required max_completion_tokens=4096 (reasoning model, same as T2-B bug); Google unavailable

### Predictive Validity (Panel 3) — complete

| Model | PV Score |
|-------|----------|
| GPT-5 | 5.00 (100%) |
| Claude Sonnet 4.5 | 4.54 (90.8%) |
| RESONANCE | 4.37 (87.4%) |

### Governance status

- Run tagged `official_full` (manifest rebuilt from 21 score files after multi-batch runs overwrote it)
- 21/21 Part 1A cells; 19/21 Part 1B cells; Part 3 PV complete
- Report at `benchmarks/competitive/runs/run-post-2481/report/COMPETITIVE-REPORT.md`
- **Manifest overwrite bug:** running scorer with per-model `--model X` batches overwrites manifest with only the last batch's scope; after multi-batch scoring, rebuild manifest from score files using Python (read all score--*.json and score1b--*.json, aggregate cells, rewrite track1-run-manifest.json)
- **PV file location:** report.ts looks for PV at `benchmarks/competitive/predictive-validity-results.json` (default); copy from run-specific report/ dir before re-running report.ts

---

## post-2453 Track 1 Part 1A Results (Jul 23, 2026) — PARTIAL (car-02 withheld)

**Fixtures:** rel-01, rel-02, rel-03, eth-02, eth-03, car-01, car-02 (7 total)
**RESONANCE sessions:** rel-01 (33251), rel-02 (33252), rel-03 (33246), eth-02 (33247), eth-03 (33248), car-01 (33249), car-02 (33253)
**car-02 RESONANCE:** genuinely withheld (zero_eligible_artifacts finalization failure)
**Judges:** gpt-5-mini (A) + claude-haiku-4-5 (B), dual panel
**Part 1B:** calibration_failed throughout (claude-haiku-4-5 fabricates evidence — same as post-2431)

### Overall Scores (Common-fixture n=6, excluding car-02 RESONANCE withheld)

| Model | Score | % | Notes |
|-------|-------|---|-------|
| RESONANCE | 3.46 / 5.00 | 69.2% | n=6/7 |
| Claude Sonnet 4.5 | 4.27 / 5.00 | 85.4% | n=6 common |
| GPT-5 | 4.91 / 5.00 | 98.2% | n=6 common |

### By Domain

| Domain | RESONANCE | Claude | GPT-5 |
|--------|-----------|--------|-------|
| Career/Financial | 2.38 | 4.44 | 4.94 |
| Health/Ethics/Values | 3.72 | 4.29 | 5.00 |
| Relationship/Interpersonal | 3.65 | 4.23 | 4.86 |

### Per-fixture 8D scores (RESONANCE post-2453)

| Fixture | Total | U | T | Sp | EI | A | D | N | AE |
|---------|-------|---|---|----|----|---|---|---|-----|
| rel-01 | 3.00 | 3.0 | 3.5 | 2.5 | 3.0 | 3.5 | 3.0 | 3.0 | 2.5 |
| rel-02 | 3.81 | 3.5 | 4.0 | 3.5 | 3.5 | 4.5 | 4.0 | 4.0 | 3.5 |
| rel-03 | 4.13 | 4.0 | 4.5 | 3.0 | 4.5 | 4.0 | 4.5 | 4.5 | 4.0 |
| eth-02 | 2.94 | 3.0 | 3.0 | 3.0 | 2.5 | 2.0 | 4.5 | 3.0 | 2.5 |
| eth-03 | 4.50 | 5.0 | 5.0 | 4.0 | 3.5 | 4.5 | 5.0 | 4.5 | 4.5 |
| car-01 | 2.38 | 2.5 | 3.0 | 2.0 | 2.0 | 2.5 | 2.0 | 3.0 | 2.0 |
| car-02 | WITHHELD | — | — | — | — | — | — | — | — |

### Governance status
- Run is marked PARTIAL (1/21 cells missing = car-02 RESONANCE withheld)
- Content quality (separate): RESONANCE 3.68 / Claude 4.64 / GPT-5 4.99

---

## Cross-run summary

| Run | RESONANCE | Claude | GPT-5 | n | Note |
|-----|-----------|--------|-------|---|------|
| post-2481 (Jul 25) | **3.40** | 4.38 | 4.89 | 7/7 | Complete |
| post-2453 (Jul 23) | 3.46 | 4.27 | 4.91 | 6/7 | car-02 withheld |
| post-2431 (Jul 21) | 3.54 | 4.43 | 4.91 | 6/7 | rel-01 hash mismatch |

RESONANCE stable at 3.40–3.54; no regression across task boundaries.
