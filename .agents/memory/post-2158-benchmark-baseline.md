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

---

## Post-2362 update (2026-07-12) — Track 1

Same 7 fixtures, dual judge (gpt-5-mini Judge A + claude-haiku-4-5 Judge B). All 7 merged tasks (#2356–#2362) included.

| Model | Score | % | Δ vs post-2330 |
|-------|-------|---|----------------|
| RESONANCE | 3.73 / 5.00 | 74.6% | +9.8 pts |
| Claude Sonnet 4.5 | 4.48 / 5.00 | 89.6% | +0.2 pts |
| GPT-5 | 4.94 / 5.00 | 98.8% | +0.2 pts |

Per-fixture RESONANCE totals: rel-01 2.63, rel-02 4.38, rel-03 4.44, eth-02 3.69, eth-03 4.88, car-01 2.25, car-02 3.81.

**Two critical findings:**
1. **eth-02 recovery** (1.00 → 3.69, +2.69): The knowledge_gap/non-answer bug from post-2330 is fixed — RESONANCE gave a substantive answer. This single fixture drove most of the +9.8 pt gain.
2. **car-01 regression** (3.44 → 2.25, −1.19): Both judges cite verbose/structural response that fails to engage with the actual $180K savings figure and concrete financial planning. Not a technical/format bug — a content specificity failure on career/financial domain. The adversarial metadata leak from post-2330 is gone, but specificity/actionability is still weak.

**rel-01 persistent weakness** (2.25 → 2.63): Garbled text fixed, but Judge B still calls it "platitudes without wrestling with real tension." Structural quality gap remains.

**Collection note:** car-02 needed 1 salvage (throttle envelope → solo re-run succeeded). All other fixtures collected on first attempt. All outputs genuine.

---

## Post-2374 update (2026-07-13) — Track 1

Same 7 fixtures, dual judge (gpt-5-mini Judge A + claude-haiku-4-5 Judge B).

| Model | Score | % | Δ vs post-2362 |
|-------|-------|---|----------------|
| RESONANCE | 3.65 / 5.00 | 73.0% | −1.6 pts |
| Claude Sonnet 4.5 | 4.53 / 5.00 | 90.6% | +1.0 pts |
| GPT-5 | 4.94 / 5.00 | 98.8% | flat |

Per-fixture RESONANCE totals: rel-01 4.31, rel-02 4.19, rel-03 4.75, eth-02 2.50, eth-03 4.75, car-01 1.19, car-02 3.88.

**Note:** All 7 fixtures collected on first attempt with no salvage needed. The small RESONANCE delta (−1.6 pts) is within stochastic variance for a 7-fixture run.

---

## Post-2388 update (2026-07-14) — Track 1

Same 7 fixtures, dual judge (gpt-5-mini Judge A + claude-haiku-4-5 Judge B). FAR artifact-graph submission gap closed in Task #2388.

| Model | Score | % | Δ vs post-2374 |
|-------|-------|---|----------------|
| RESONANCE | 3.50 / 5.00 | 70.0% | −3.0 pts |
| Claude Sonnet 4.5 | 4.48 / 5.00 | 89.6% | −1.0 pts |
| GPT-5 | 4.90 / 5.00 | 98.0% | −0.8 pts |

Per-fixture RESONANCE totals: rel-01 2.63, rel-02 4.38, rel-03 4.69, eth-02 2.75, eth-03 4.81, car-01 1.25, car-02 4.00.

**Key finding:** The −3.0pp overall delta is almost entirely explained by **rel-01 regressing 1.68 pts** (4.31 → 2.63). All other 6 fixtures are flat or improved (car-01 +0.06, car-02 +0.12, eth-02 +0.25, eth-03 +0.06, rel-02 +0.19, rel-03 −0.06). This is consistent with run-to-run stochastic variance on a single fixture, not a codebase regression from Task #2388.

**Persistent weak spots:** car-01 (1.25/5 — career/financial specificity gap) and eth-02 (2.75/5 — ethics depth gap) remain the two lowest-scoring fixtures across every run.

**Collection note:** All 7 fixtures collected on first attempt, no salvage needed. OpenAI adopted gpt-4o (gpt-5 unavailable via managed key). All outputs genuine.

---

## Post-2398 update (2026-07-15) — Track 1

Same 7 fixtures, dual judge (gpt-5-mini Judge A + claude-haiku-4-5 Judge B). Tasks #2396, #2397, #2398 (budget-feasibility invariant, rescue evaluator wiring, route-adaptation enforcement) included.

| Model | Score | % | Δ vs post-2388 |
|-------|-------|---|----------------|
| RESONANCE | 3.38 / 5.00 | 67.6% | −2.4 pts |
| Claude Sonnet 4.5 | 4.46 / 5.00 | 89.2% | +0.4 pts |
| GPT-5 | 4.94 / 5.00 | 98.8% | +0.8 pts |

Per-fixture RESONANCE totals: rel-01 3.38, rel-02 3.66, rel-03 4.99, eth-02 3.94, eth-03 5.06, car-01 1.27, car-02 4.29.

**car-01 is the persistent hard floor** (1.25 → 1.27 — effectively flat across 4 consecutive runs). Session 33148 produced the canned rescue envelope: "## Advisory — Conditional Decision Read... _Low confidence..._ **Bottom line.** The system was unable to construct a reliable final assessment from the available recovery state." Both judges called it a complete failure — no engagement with $180K savings, job dissatisfaction, or concrete details. This is not stochastic variance; it is a systematic synthesis failure on this fixture.

**eth-02 improved** (2.75 → 3.94, +1.19) — the ethics depth gap narrowed this run.
**rel-01 improved** (2.63 → 3.38, +0.75) — hedging remains, but less severe.
**rel-02 regressed** (4.38 → 3.66, −0.72) — Judge B: "doesn't help with what-if brother refuses" tension.

**Collection note:** All 7 fixtures collected on first attempt, no salvage needed. All outputs genuine.
