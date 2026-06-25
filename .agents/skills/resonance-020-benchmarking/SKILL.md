---
name: resonance-020-benchmarking
description: Load when running, modifying, or interpreting RESONANCE benchmark collection, scoring, or reporting.
---

# RESONANCE Benchmarking

## Purpose
Governs all benchmark operations: collection procedure, scoring configuration, report generation, and interpretation.

## When To Invoke
- Before running any benchmark collection
- When modifying benchmark runner scripts
- When modifying scorer configuration
- When interpreting benchmark results

## When Not To Invoke
- For runtime code changes (benchmark scripts are separate from runtime)
- When benchmarks have not been explicitly authorized by the user

## Required Reading Before Action
- `.agents/memory/benchmark-collection-procedure.md` — COMPLETE benchmark procedure (mandatory read)
- `resonance-engineering-os/08_TESTING_AND_BENCHMARKING_MANUAL.md` — full testing and benchmarking manual

## Relevant Files To Inspect
- `.local/bench-runner.mjs` — Track 1 collection runner
- `.local/t2a-runner.mjs` — T2-A batch collection runner
- `scripts/benchmarks/competitive/score-track1.ts` — Track 1 scorer
- `scripts/benchmarks/competitive/score-track2.ts` — Track 2 scorer
- `scripts/benchmarks/competitive/report.ts` — Report generator
- `benchmarks/competitive/` — Output and score directories
- `benchmarks/fixtures/` — Benchmark fixture inputs

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | Benchmark runner scripts, scorer configuration, report generation |
| SAFE TO MODIFY | OUTPUT_DIR variable in bench-runner.mjs, ALL_MODELS in report.ts (must be updated before each run) |
| READ ONLY | Benchmark fixture content (changing invalidates historical comparisons), competitor output files |
| REQUIRES HUMAN APPROVAL | Running any benchmark collection; changing judge model; changing fixture set; scoring a run; claiming benchmark improvement |

## Core Invariants
1. Benchmarks run ONLY when user explicitly says "run the benchmark"
2. Fix ALL issues first, run ONE clean benchmark, score — never benchmark between incremental fixes
3. `bench-runner.mjs` OUTPUT_DIR must be updated for each run (stale dir causes silent skips)
4. `report.ts` ALL_MODELS must be updated before each run (stale values silently drop new models)
5. `ModelOutput.output` must be a plain string — never a nested object
6. OPENAI_COMPLETIONS_URL must point to Replit modelfarm proxy (not api.openai.com)
7. Track 1 invite code: BENCH-BASELINE; T2-A invite codes: BENCH-B1 through BENCH-B4
8. T2-A: run at ≤5 concurrent sessions (15 concurrent saturated the queue)
9. `gpt-5-mini` judge: `max_completion_tokens` 4096+, omit `response_format:json_object`

## HARD STOP Rules
- First fixture all-failed → providers down → STOP
- Collector exits 1 → STOP, do not wipe, do not resume
- App restart during collection → all in-flight sessions dead → STOP
- >3 collector invocations → STOP
- >50% failed sessions → do not score

## Downstream Consumers
- **Product quality claims** — benchmark scores are the primary quality evidence
- **Competitive comparisons** — Track 1 compares RESONANCE to competitors on same fixtures
- **Report generation** — `report.ts` aggregates scores into COMPETITIVE-REPORT.md
- **Historical comparability** — any methodology change makes past scores non-comparable
- **Regression detection** — benchmark is the long-term regression signal
- **User trust** — scores inform product confidence claims to users

## Required Search Procedure
```bash
# Confirm OUTPUT_DIR is fresh
grep -n "OUTPUT_DIR" .local/bench-runner.mjs

# Confirm ALL_MODELS is current
grep -n "ALL_MODELS" scripts/benchmarks/competitive/report.ts

# Confirm state is clear
cat .local/bench-state.json 2>/dev/null
```

## Implementation Rules
- Pre-create output directory before running create phase
- Clear state file before each run
- Never create additional sessions when IDs are in state
- Use `--inputs` flag (not `--input`) for scorer

## Verification Hierarchy
```
Level 1 — PRE-RUN CHECK: Confirm user authorization exists
Level 2 — CONFIGURATION CHECK: OUTPUT_DIR updated, ALL_MODELS current, state cleared
Level 3 — SMOKE TEST: First fixture passes (providers are up)
Level 4 — COLLECTION: Run with hard stop rules active
Level 5 — FAILURE CHECK: <50% failed sessions before scoring
Level 6 — SCORING: Run scorer with correct flags
Level 7 — COMPARABILITY: State whether historical scores are comparable
Level 8 — REPORT: Update COMPETITIVE-REPORT.md
```

## Required Documentation Updates
- After any methodology change, note non-comparability of historical scores

## Common Wrong Fixes

❌ **Running a benchmark as a mid-task verification step**
Benchmarks are expensive and slow. They are not unit tests. Mid-task benchmarking produces noise, not signal — the system state is mid-change.

❌ **Not updating OUTPUT_DIR before collection**
Stale OUTPUT_DIR causes the runner to silently skip fixtures that already have output files, producing an incomplete run scored as if it were complete.

❌ **Not updating ALL_MODELS in report.ts**
Stale ALL_MODELS silently excludes new models from aggregation. The report shows artificially low coverage.

❌ **Running T2-A at 15 concurrent sessions**
15 concurrent saturates the 8-slot queue (42–60s wait/slot), causing all sessions to time out and fail. Use ≤5 concurrent or sequential.

❌ **`ModelOutput.output` as a nested object**
The judge prompt receives `[object Object]` as the text to evaluate. Scores are garbage but look superficially valid.

❌ **Claiming benchmark improvement from unit tests**
Unit test pass is not benchmark improvement. Only a scored benchmark run constitutes quality evidence.

## Forbidden Shortcuts
- Do not run benchmarks without user authorization
- Do not score a run with >50% failures
- Do not run benchmark as a mid-task verification step

## Completion Checklist
- [ ] User explicitly authorized this benchmark run
- [ ] OUTPUT_DIR updated
- [ ] ALL_MODELS updated
- [ ] State cleared
- [ ] Output directory pre-created
- [ ] All issues fixed BEFORE collection (not during)

## Completion Report Requirements
Document benchmark run configuration, any HARD STOP events, and whether historical scores are comparable.
