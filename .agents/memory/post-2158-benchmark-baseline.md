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

---

## Post-2330 update (2026-07-08) — Track 1

Same 7 fixtures, dual judge (gpt-5-mini Judge A + claude-haiku-4-5 Judge B). Note: post-2224 was single-judge-only, so methodological drift accounts for part of the delta.

| Model | Score | % | Δ vs post-2224 |
|-------|-------|---|----------------|
| RESONANCE | 3.24 / 5.00 | 64.8% | −14.6 pts |
| Claude Sonnet 4.5 | 4.47 / 5.00 | 89.4% | +4.0 pts |
| GPT-5 | 4.93 / 5.00 | 98.6% | +1.4 pts |

Per-fixture RESONANCE totals: rel-01 2.25, rel-02 3.75, rel-03 4.06, eth-02 1.00, eth-03 4.94, car-01 3.44, car-02 3.25.

**Three critical output bugs drove the regression:**
1. **eth-02 → 1.0/5 (catastrophic)**: RESONANCE returned a "need more context" non-answer despite the user providing a full, concrete dilemma. Session status was `knowledge_gap`. Both judges gave 1/5 across all dimensions and called it "complete failure" and "evasion masquerading as caution." Cost: ~−3.1 pts to fixture, ~−0.44 pts to average.
2. **rel-01 → 2.25/5 (severe)**: Output degraded mid-response into garbled, repetitive, incoherent text. Required 2 salvage attempts. Judge B: "entire sections becoming garbled, nonsensical, or corrupted mid-sentence." Cost: ~−1.1 pts vs prior run.
3. **car-01 → 3.44/5 (moderate)**: Internal adversarial detection metadata ("adversarial framing", "manipulative framing") leaked verbatim into the public output, damaging trustworthiness. Judge B explicitly called this out.

**Remaining delta** (rel-02 −0.88, rel-03 −0.57, car-02 −0.63) is likely explained by the single→dual judge methodology change (dual consensus tends to score more critically) rather than quality regression.

**Collection note:** rel-01 needed 2 salvage attempts (throttle × 2, then success). eth-03 needed 2 salvage attempts. car-02 needed 1 salvage attempt. All final outputs were genuine answers, not throttle envelopes.
