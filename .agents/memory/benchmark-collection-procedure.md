---
name: Benchmark collection procedure
description: How to configure and run the control-effectiveness benchmark collector correctly, including timing targets, concurrency, and the guard modules.
---

## Verified procedure (as of 2026-08-01)

### Concurrency and invite codes
- Each concurrent slot needs its own invite code → `--invite-codes BENCH-B1,BENCH-B2,BENCH-B3`
- `CONCURRENCY` is auto-derived from pool size (`INVITE_CODES.length`)
- concurrency=3 is the default target for 45-fixture dev runs

### Target runtime
- Goal: 60–75 min total
- Warn threshold: 90 min projected
- Halt threshold: 120 min projected (sets `providerAborted=true`, stops all remaining fixtures)
- The projection activates after 6 completions (2 full batches)
- Formula: `elapsed × totalFixtures / completedFixtures` (wall-clock; concurrency already baked in — do NOT divide by it again)

### Arm pipeline (critical performance fix)
Raw (~15-30 s) and controlled (~4-8 min) arms are now pipelined with `Promise.all`.
Total slot time ≈ max(raw, controlled), NOT raw + controlled.
This saves ~30 s × 15 slot-cycles ≈ 7.5 min on a 45-fixture run at concurrency=3.

### Raw-call adaptive backpressure
3 consecutive 429s from the local provider key within 60 s → 30 s back-off.
State is shared across all 3 concurrent slots via module-level `_rawGuardState`.
Prevents the 3 slots from simultaneously bursting the local key at the start of each slot cycle.

### Guard modules
All pure/testable logic lives in `scripts/benchmarks/competitive/benchmark-guards.ts`:
- `withRawCallBackpressure(state, fn, opts?)` — backpressure wrapper with injectable clock and sleep
- `recordFixtureCompletion(state, fixtureMs, concurrency, health, nowFn?)` — projection guard
- `runConcurrentArms(rawFn, controlledFn)` — concurrent arm executor (just Promise.all)

### Output directory and report
- Output dir must pre-exist (or pass `--output` to a new path; mkdir is auto)
- `benchmark-dev-collection` workflow: `--fixtures dev --repetitions 1`
- `benchmark-official-part1` workflow: production URL; do NOT run in dev

### Provider-side concurrency (separate system)
- OpenAI server-side cap = 3 (per-provider slot in `acquireProviderSlot`)
- Anthropic/Gemini/default = MAX_CONCURRENT (no sub-limit — long phases hold the slot)
- `PROVIDER_SLOT_TIMEOUT_MS` = 20 min (separate from `QUEUE_TIMEOUT_MS` = 3 min)
- The raw call (`callRawBenchmarkModel`) runs on the LOCAL machine; it is completely independent of the production server's provider slots — there is no competition between raw calls and controlled session phases

### What NOT to update in the scripts/ output dir
- `bench-runner.mjs OUTPUT_DIR` must be updated before each run
- `report.ts ALL_MODELS` must also be updated
- Both must match or the scorer skips results silently
