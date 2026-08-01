---
name: Benchmark pilot wave quality gate
description: evaluatePilotGate() in benchmark-guards.ts; collect-control-pairs.ts runs first 3 fixtures before the full 45.
---

## Purpose

In non-smoke mode with >3 fixtures, `collect-control-pairs.ts` runs the first 3 fixtures as a "pilot wave" before the main batch. If the pilot detects provider degradation, attribution failure, or sustained 429s, `process.exit(1)` is called before spending quota on remaining fixtures.

## Gate conditions (any one fails the gate)

1. Any controlled run produced `publication_state === "failed"` — provider degraded
2. All runs show `pair_mode === "invalid_model_attribution"` — attribution tracking broken
3. ≥2 raw arms hit 429 — local provider key rate-limited
4. `runTimeState.capacityExceeded` is true — projection already halted

"withheld" and "certified" are both valid controlled run outcomes — withheld is expected RESONANCE behaviour.

## Implementation

- `evaluatePilotGate(runs: PilotWaveRun[], runTimeState: RunTimeState): PilotGateResult` in `benchmark-guards.ts`
- `collect-control-pairs.ts` imports and calls it; builds `PilotWaveRun[]` by reading the written output JSON files after pilot tasks complete
- Smoke mode and fixture sets ≤3 bypass the pilot gate

## How to invoke pilot without full run

```bash
# Debug a single fixture:
npx tsx scripts/benchmarks/competitive/collect-control-pairs.ts --smoke --fixtures car-01 ...
```
