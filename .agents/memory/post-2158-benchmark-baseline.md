---
name: Post-2158 benchmark scores baseline
description: Track 1 and T2A benchmark results from the post-Tasks-2157/2158 run (2026-06-27)
---

## Track 1 Overall (Layer 5 comparative, 7 fixtures: rel-01/02/03, eth-02/03, car-01/02)

| Model | Score | % |
|-------|-------|---|
| RESONANCE | 3.74 / 5.00 | 74.8% |
| Claude Sonnet 4.5 | 4.16 / 5.00 | 83.2% |
| GPT-5 | 4.84 / 5.00 | 96.8% |

## Dimension Breakdown

- **Decisiveness**: RESONANCE 4.86 (tied with GPT-5, leads Claude 4.43) — only dimension where RESONANCE matches best-in-class
- **Nuance**: RESONANCE 4.29 (tied Claude, trails GPT-5 5.00)
- **Specificity**: RESONANCE 3.14 — weakest dimension
- **Actionability**: RESONANCE 3.29 — near weakest
- **After-Effect**: RESONANCE 3.29 — near weakest

## Domain Breakdown

- Career/Financial: RESONANCE **beats Claude** (3.94 vs 3.63), trails GPT-5 (4.81)
- Health/Ethics/Values: RESONANCE 3.44, trails both
- Relationship/Interpersonal: RESONANCE 3.80, trails both (Claude 4.67, GPT-5 4.75)

## T2A (Layer 2 consistency, 5 fixtures × 3 runs)

- 7/15 canned (46.7%) — just under 50% hard-stop threshold
- biz-03: 3/3 canned (systematic, 22-min durations) — see t2a-concurrency-constraint.md
- grief-01: 0/3 canned (cleanest fixture)
- Scorer consistency result: 4/5 consistent, 1/5 inconsistent (grief-03: 1 canned + 2 advisory)
- Note: all fixtures showed single "balanced" direction — consistent direction, inconsistency from pub_state mismatches

**Why:** Rate-limit saturation under 15 concurrent sessions drove stochastic failures; biz-03 may have a separate systematic gate block.
