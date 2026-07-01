---
name: Benchmark head-to-head is single-judge here; report must say so
description: Why Track-1 competitive head-to-head scores are single-judge/degraded in this env, and the JSON-parity rule for surfacing it
---

# Head-to-head Track-1 scoring is single-judge in this environment

The competitive Track-1 head-to-head scorer is designed for TWO judges:
- Judge A = gpt-5-mini via the local modelfarm OpenAI proxy (works).
- Judge B = Claude, which calls `api.anthropic.com` DIRECTLY and requires
  `ANTHROPIC_API_KEY`. That secret does not exist here, so Judge B can never run.

Result: every recent run is `judge_mode: single_a_only` — gpt-5-mini grades ALL
models, **including GPT-5's own output** (same-family bias). This is the most
likely reason GPT-5 tops the table near-perfect (e.g. GPT-5 4.86 vs RESONANCE
3.97 vs Claude 4.27 on the post-2224 set). Treat any such head-to-head number as
a **degraded, single-judge snapshot**, NOT a fair cross-family comparison.

**A genuinely comparable score requires an Anthropic key AND explicit user
authorization to re-run scoring** (constitution rule #9 gates benchmark runs).

## Report-parity rule (the fix that must not regress)

`summarizeJudges()` in `report.ts` produces `{label, degraded, notice, modes,
dual_count, single_count, total_scored}`. This block MUST be embedded in the
authoritative machine file `competitive-report.json` (via `buildReport()`), not
only in `COMPETITIVE-REPORT.md`. Previously the Markdown warned but the JSON read
clean — so any consumer of the JSON silently over-trusted the numbers.

**Why:** the whole point of this scorer is trustworthy output; a warning that
lives only in the human report while the machine file looks comparable is exactly
the silent-misleading failure it exists to prevent.

**How to apply:**
- Absent `judge_mode` is treated as `"unknown"` and counts as degraded — never
  assume dual. Only an explicit `"dual"` on every score yields `degraded: false`.
- Regenerating a report from existing scores is deterministic (no LLM) and is
  allowed without a benchmark-run authorization; the scores stay byte-identical,
  only the additive `judges` block + timestamp change.
- The benchmark report tests live under `tests/benchmark/quick-wins/` and only
  run via `vitest.benchmark.config.ts` (the default vitest include does NOT cover
  that path).
