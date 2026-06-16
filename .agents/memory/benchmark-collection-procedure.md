---
name: Benchmark collection procedure
description: Correct process for running T2-A/T2-B benchmarks — fix everything first, then one clean run
---

## The Rule

**Fix all known issues first. Run the benchmark ONCE. Score. Done.**

Never run a benchmark between incremental fixes. Every partial run wastes invite-code uses and money. The correct sequence is:

1. Identify ALL fixes needed (from prior benchmark results, task goals, etc.)
2. Apply ALL fixes in code
3. Restart the app
4. Run ONE clean batch collection
5. Score it

## T2-A Batch Collection (correct command)

```bash
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"
npx tsx scripts/benchmarks/competitive/collect-track2.ts \
  --mode t2a-batch \
  --invite-codes BENCH-BASELINE,BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4 \
  --output benchmarks/competitive/track2/<task-dir>
```

- concurrency is auto-derived from the invite-code pool (5 codes = concurrency 5)
- 15 fixtures × 3 runs = 45 sessions total
- already-collected files are SKIPPED automatically
- do NOT use the shell scripts (run-cg-validation-v3/v4.sh) — they run sequentially

## T2-A Scoring

```bash
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"
npx tsx scripts/benchmarks/competitive/score-track2.ts \
  --track t2a \
  --base benchmarks/competitive/track2/<task-dir>
```

## Wipe and Restart a Task's Output

If partial/stale files exist from before a code fix, delete them before re-running:

```bash
rm -rf benchmarks/competitive/track2/<task-dir>/t2a/
```

OR selectively delete only the affected fixtures:

```bash
rm -f benchmarks/competitive/track2/<task-dir>/t2a/<fixture>--run-*.json
```

**Why:** Files already on disk are skipped by the collector. Stale files from before a fix will corrupt the score — you'll be scoring a mix of old (broken) and new (fixed) sessions.

## When Pending Tasks Touch Benchmark-Related Code

Do NOT run the benchmark until all pending tasks that touch:
- route classification (`llm-route-classifier.ts`, `deep-shield.ts`, `execution-governor.ts`)
- finalization gate (`finalization-gate.ts`)
- phase classification (`phase-classification.ts`)
- synthesis pipeline (`final-answer-synthesizer.ts`, `authoritative-synthesis-state.ts`)
- publication state logic

...have been COMPLETED and merged. A benchmark run against code that is about to change is wasted.

## Key Infrastructure

- Invite codes: **BENCH-B1, BENCH-B2, BENCH-B3, BENCH-B4 only** (concurrency=4)
- **BENCH-BASELINE is permanently viewOnly** (243+ prior sessions exhausted its write quota) — NEVER include it in --invite-codes; it causes silent dispatch failures
- OPENAI_COMPLETIONS_URL must be set to the Replit modelfarm proxy (not api.openai.com)
- Validation bypass token in VALIDATION_BYPASS_TOKEN env var is used automatically by collect-track2.ts

## Resume-Capable Collector

collect-track2.ts now has a resume mechanism using `.session-state.json` in the output dir:
- After each dispatch, saves `{sessionId, cookie}` immediately (before polling)
- On re-run, re-attaches to in-progress sessions using saved cookie (bypass headers alone 401)
- `shouldSkip()` skips sessions whose output files already exist
- If you need a clean restart: delete `.session-state.json` AND the t2a/ output files for the sessions you want to re-run
