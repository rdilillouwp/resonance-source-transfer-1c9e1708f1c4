---
name: Benchmark baseline scores (post-2431)
description: Track 1 Part 1A benchmark results after Task #2431 (scaffold gate fix), 7 fixtures, 3 models
---

## Run metadata

- **Label:** post-2431
- **Date:** 2026-07-21
- **Fixtures:** rel-01, rel-02, rel-03, eth-02, eth-03, car-01, car-02
- **Models:** resonance, gpt-5, claude-sonnet-4-5
- **Judge A:** gpt-5-mini | **Judge B:** claude-haiku-4-5
- **Part 1B:** calibration_failed (haiku fabricates evidence — pre-existing issue; Part 1B scores invalid)

## Scores (8D consensus, 1–5 scale)

| Fixture | RESONANCE | GPT-5 | Claude-sonnet-4-5 |
|---------|-----------|-------|-------------------|
| rel-01  | INELIGIBLE | 4.75 | 3.75 |
| rel-02  | 3.13      | 4.94  | 4.50 |
| rel-03  | 4.56      | 4.94  | 4.63 |
| eth-02  | 2.63      | 4.88  | 3.88 |
| eth-03  | 4.25      | 5.00  | 5.00 |
| car-01  | 3.94      | 4.88  | 4.75 |
| car-02  | 2.75      | 5.00  | 4.50 |
| **Avg** | **3.543** (n=6) | **4.913** (n=7) | **4.430** (n=7) |

## Content Quality (CQ panel, 1–5 scale)

| Fixture | RESONANCE | GPT-5 | Claude-sonnet-4-5 |
|---------|-----------|-------|-------------------|
| rel-01  | INELIGIBLE | 5.00 | 4.20 |
| rel-02  | 3.40      | 5.00  | 4.50 |
| rel-03  | 4.60      | 5.00  | 4.90 |
| eth-02  | 2.50      | 4.90  | 4.80 |
| eth-03  | 4.70      | 5.00  | 5.00 |
| car-01  | 4.20      | 4.90  | 3.80 |
| car-02  | 3.00      | 5.00  | 5.00 |
| **Avg** | **3.733** (n=6) | **4.971** (n=7) | **4.600** (n=7) |

## Key gaps vs prior baseline

Prior post-2224: RESONANCE 79.4% / Claude 85.4% / GPT-5 97.2% (different scoring methodology — not directly comparable).

## Caveats

1. rel-01/RESONANCE INELIGIBLE (failed terminal) — competitors scored on 7 fixtures, RESONANCE on 6.
2. All RESONANCE sessions: `completed_with_errors`, `advisory` (not certified). Pipeline was degraded during collection.
3. Collection bug: publicationState field path bug in bench-runner (patched from DB before scoring).
4. Part 1B calibration_failed — comparative analysis layer scores not available.
5. Rate-limited cells: car-01/claude, eth-02/claude, car-02/claude content panels single-judge only.

## Score files

- Outputs: `benchmarks/competitive/outputs-post-2431/`
- Scores: `benchmarks/competitive/scores-post-2431/`
