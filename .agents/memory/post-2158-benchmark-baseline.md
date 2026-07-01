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

---

## Post-2224 update (2026-07-01) — Track 1

Same 7 fixtures, Judge A only (gpt-5-mini; no Anthropic key → single_a_only).

| Model | Score | % | Δ vs post-2158 |
|-------|-------|---|----------------|
| RESONANCE | 3.97 / 5.00 | 79.4% | +4.6 pts |
| Claude Sonnet 4.5 | 4.27 / 5.00 | 85.4% | +2.2 pts |
| GPT-5 | 4.86 / 5.00 | 97.2% | +0.4 pts |

- RESONANCE improved most; still trails both competitors overall.
- Per-fixture resonance totals: rel-01 3.38, rel-02 4.63, rel-03 4.63, eth-02 4.13, eth-03 5.00 (ties GPT-5, beats Claude 4.00), car-01 3.25, car-02 3.88.
- Collection note: 3/7 (rel-02, rel-03, eth-02) first came back as throttle envelopes under 7-way concurrency; salvaged by solo re-run (see benchmark-provider-timeout-vs-quota.md). Scored outputs are all genuine.
- T2A for post-2224: pending concurrency decision (BATCH_SIZE=5 default risks the same saturation).
