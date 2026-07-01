---
name: Benchmark head-to-head dual-judge — secret name mismatch was the blocker
description: Why Track-1 head-to-head was stuck single-judge (wrong secret name, NOT a missing key), how it was fixed, and the fair cross-family baseline it produced
---

# Head-to-head Track-1 dual-judge: the blocker was a secret NAME MISMATCH

The competitive Track-1 head-to-head scorer uses TWO judges:
- Judge A = gpt-5-mini via the local modelfarm OpenAI proxy (`OPENAI_COMPLETIONS_URL`).
- Judge B = `claude-haiku-4-5`, which calls `api.anthropic.com` DIRECTLY.

For a long time every run was `judge_mode: single_a_only` and the report was
flagged degraded. The assumed cause was "no Anthropic key exists here." **That was
wrong.** A valid Anthropic key DOES exist — it is just stored under the secret name
`Anthropic_API`, while `score-track1.ts` only read `process.env.ANTHROPIC_API_KEY`.
A name mismatch, not a missing credential, disabled Judge B.

**Fix (do not regress):** `getAnthropicKey()` in `score-track1.ts` resolves
`ANTHROPIC_API_KEY || Anthropic_API || ANTHROPIC_API` and is used in both
`judgeWithClaude` and the `scoreOutput` dual-mode guard. With it, runs are
`judge_mode: "dual"` and the report is `degraded: false`.

**Env gotcha:** secrets are visible to bash/tsx but NOT inside the code_execution
JS sandbox — verify Anthropic reachability from a shell (`claude-haiku-4-5` → 200),
not from code_execution.

## Fair cross-family baseline (2026-07, 7-fixture set)

Fixtures: car-01, car-02, eth-02, eth-03, rel-01, rel-02, rel-03. Consensus of
Judge A (gpt-5-mini) + Judge B (claude-haiku-4-5):

- GPT-5 = **4.91** (98.2%)
- Claude Sonnet 4.5 = **4.55** (91.0%)
- RESONANCE = **3.80** (76.0%) — **last place**

This is robust, not a same-family artifact: BOTH judges independently rank
RESONANCE last (Judge A gpt5mini 3.90, Judge B claude 3.70). RESONANCE is weakest
on decision/relationship prompts (car-02 2.94, rel-01 2.69, car-01 3.25) and
strongest on ethics/reflection (eth-03 4.56, rel-03 4.63). The fair judge did not
produce a win — the gap is real and must be closed via output quality, not scorer
config. (Old single-judge snapshot was 3.97 / 4.27 / 4.86.)

## Report-parity rule (the fix that must not regress)

`summarizeJudges()` in `report.ts` produces `{label, degraded, notice, modes,
dual_count, single_count, total_scored}` and MUST be embedded in the machine file
`competitive-report.json` (via `buildReport()`), not only in `COMPETITIVE-REPORT.md`.
Absent `judge_mode` is treated as `"unknown"` = degraded; only an explicit `"dual"`
on every score yields `degraded: false`.

**Why:** the whole point of this scorer is trustworthy output; a warning that lives
only in the human report while the machine JSON reads clean is exactly the
silent-misleading failure it exists to prevent.

**How to apply:**
- Regenerating a report from existing scores is deterministic (no LLM) and needs no
  benchmark-run authorization; scores stay byte-identical, only the additive
  `judges` block + timestamp change.
- Actually RUNNING the scorer (LLM judge calls) is a benchmark run — constitution
  rule #9 requires explicit user authorization first.
- Dual-judge scores live in `benchmarks/competitive/scores-dualjudge/`; the scorer
  is resume-safe (skips valid existing files unless `--overwrite`). ~44s per
  fixture×3-models; run 1–2 fixtures per call to stay under tool time limits.
- Benchmark report tests run only via `vitest.benchmark.config.ts` (default vitest
  include does NOT cover that path).
