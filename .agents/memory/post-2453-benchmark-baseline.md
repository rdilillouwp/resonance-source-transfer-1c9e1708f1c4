---
name: Benchmark baseline scores (post-2453)
description: post-2453 Track 1 Part 1A final scores for RESONANCE vs GPT-5 vs Claude-sonnet-4-5 across 7 fixtures.
---

## post-2453 Track 1 Part 1A Results (Jul 23, 2026)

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

### Per-fixture 8D scores (RESONANCE)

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
- Report is diagnostic only; not a complete official run per governance
- Content quality (separate): RESONANCE 3.68 / Claude 4.64 / GPT-5 4.99

### Comparison to post-2431 baseline (Jul 21)
post-2431 T1: RESONANCE 3.543 (n=6) / Claude 4.430 (n=7) / GPT-5 4.913 (n=7)
post-2453 T1: RESONANCE 3.46 (n=6) / Claude 4.27 (n=6 common) / GPT-5 4.91 (n=6 common)

Note: post-2431 had rel-01 RESONANCE ineligible (hash mismatch in original collection) + different fixture alignment. Direct comparison requires caution.
