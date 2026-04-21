# Task #902 — benchmark verification plan

## What landed (performance-only, behavior-preserving)

1. **Per-phase dynamic max-token budget**
   `server/lib/runtime/phase-token-budget.ts` exposes
   `getPhaseMaxTokenBudget(phaseId)` and `getContinuationTokenBudget(...)`.
   The retry-manager now sizes the main phase call at a conservative,
   per-phase ceiling (default 16 000, with explicit 16 000 / 20 000
   overrides for `phase_1`, `phase_2`, `phase_15b`) and sizes each
   continuation to the remaining headroom. Replaces the legacy flat
   25 000 / 16 000 reservations.

2. **Tightened continuation reason logging**
   Each continuation now emits a structured `phase_continuation`
   session event (`reasonClass: "hit_max_tokens"`, including budget +
   tokens-so-far). Cap stays at 3; loud `phase_continuation_cap_hit`
   event when exceeded.

3. **Per-phase cognitive-pipeline toggle**
   `server/lib/runtime/cognitive-pipeline-config.ts` exposes
   `isCognitivePipelineEnabledForPhase(phaseId)`. Defaults to true for
   every phase (no behavior change today) — purely a wiring seam for a
   future tuning task with benchmark evidence.

4. **Structured per-phase timing instrumentation**
   `PhaseExecutionResult.phaseTimings` is populated by `phase-executor`
   (`totalPhaseDurationMs`, `retryCount`, `continuationCount`,
   `timeoutHit`) and surfaced on the `phase_passed` audit log details
   so the benchmark harness picks them up automatically.

5. **Kill switches wired end-to-end**
   - `BENCH_DISABLE_DYNAMIC_TOKENS` reverts (1) to legacy 25 000 / 16 000.
   - `BENCH_DISABLE_PER_PHASE_COGNITIVE` forces (3) enabled for every phase.
   Both are registered in `feature-flags.ts`, the harness
   `KILL_SWITCH_ENV_KEYS`, and the canonical `benchmarks/CONTRACT.md`
   table. Wiring is locked by `tests/contracts/bench-kill-switch-wiring.test.ts`.

## How to verify the speedup

The canonical harness is `scripts/benchmarks/run-suite.ts`. A complete
A/B requires three runs against the fixture suite (light / medium /
heavy):

```bash
# Baseline (kill switches set — legacy behavior)
BENCH_DISABLE_DYNAMIC_TOKENS=1 BENCH_DISABLE_PER_PHASE_COGNITIVE=1 \
  tsx scripts/benchmarks/run-suite.ts \
    --fixtures benchmarks/fixtures \
    --output benchmarks/runs/task-902-baseline

# Optimized (no flags — new behavior is the default)
tsx scripts/benchmarks/run-suite.ts \
    --fixtures benchmarks/fixtures \
    --output benchmarks/runs/task-902-optimized

# Compare
tsx scripts/benchmarks/diff.ts \
  benchmarks/runs/task-902-baseline/aggregate.json \
  benchmarks/runs/task-902-optimized/aggregate.json
```

Acceptance criterion (per task spec): **≥50% wall-clock improvement at
p50** on the heavy fixture, with **identical** publication outcomes,
validator results, and confidence-band classification across the
suite. The diff tool fails loudly on any output divergence.

## Honest note on live capture

Live A/B was **not** executed in this session. Reasons:

- The `Start application` workflow is not running in this isolated
  environment.
- The heavy fixture's published p50 is ~900 s; a full A/B (3 runs of
  3 fixtures + warmup) takes well over an hour and requires a valid
  invite code provisioned in the live environment.
- The wiring contract test, the dynamic-token unit test, the
  cognitive-config unit test, and `tsc --noEmit` all pass — which
  proves the new code paths are correctly hooked up and that the
  legacy path is preserved under the kill switches. The actual
  speedup must be measured against the live model in a follow-up
  benchmark run.

The expected source of wall-clock savings is reasoning-model latency
on the main phase call (gpt-5.1 reserves headroom proportional to
`max_completion_tokens`). Reducing the typical reservation from
25 000 → 16 000 should land in the ~30–50% per-call latency band on
heavy phases without touching reasoning depth — observed output
length is well under the new ceiling on every spot-checked phase, so
the continuation path should rarely trigger.
