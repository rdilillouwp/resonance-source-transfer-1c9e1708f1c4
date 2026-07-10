---
name: Track 1 scorer — dual-judge comparability requirement
description: Competitor score files created when ANTHROPIC key was unavailable are silently treated as "valid" and skipped by score-track1.ts, producing an apples-to-oranges comparison against freshly dual-judged RESONANCE scores.
---

`score-track1.ts` skips re-scoring any existing `score--<model>--<fixture>.json` file it considers "valid" (no session mismatch, not past `--since`) even if that file was produced in `judge_mode: "single_a_only"` (judge B/Anthropic unavailable at collection time). It does not distinguish judge-mode completeness when deciding what counts as "already scored."

**Why this matters:** judge B (claude-haiku) tends to score more critically/differently than judge A (gpt-5-mini) — see rel-01 example: judge A gave RESONANCE 3.75, judge B gave 2.25, consensus 3.0. If RESONANCE is freshly scored in dual mode but historical competitor (gpt-5 / claude-sonnet-4-5) files from an earlier run stayed in single_a_only mode, RESONANCE is effectively being held to a stricter 2-judge average while competitors keep their more lenient single-judge score — a hidden, systematic bias against RESONANCE in the aggregate report.

**How to apply:** before trusting any Track 1 comparison, check `judge_mode` on every score file in play (`grep -l single_a_only` or inspect JSON directly). If any side of the comparison is single-judge while the other is dual, re-run `score-track1.ts --overwrite` (scoped to the affected `--fixture`/`--model`) for the stale side once both judge providers are confirmed reachable, before drawing conclusions from the aggregate `COMPETITIVE-REPORT.md`.
