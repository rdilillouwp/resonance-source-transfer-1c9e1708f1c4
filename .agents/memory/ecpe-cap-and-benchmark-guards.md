---
name: ECPE cap and benchmark guards (tasks #1826–#1846)
description: Runtime guards added for ECPE cap, benchmark session protection, watchdog race, publication state guard, and scoring fixes
---

## ECPE certified→advisory cap (#1826)
In finalization-gate.ts, immediately after v2Pub is initialized (line ~822),
check `ai.ecpePipelineError === true` and if v2Pub is "certified", downgrade to
"advisory". Uses `storage.updateSessionAdaptiveIntelligence` (NOT patchAdaptiveIntelligence
which doesn't exist in that scope).

**Why:** Evidence integrity could not be confirmed when ECPE threw; certified output
requires confirmed evidence integrity.

## Benchmark session protection (#1838)
Added `NOT COALESCE(benchmark_eligible, FALSE)` to the stale user-session cleanup
WHERE clause in `storage.cleanupStaleSessions`. Benchmark sessions take hours;
15-min watchdog was destroying them.

## Watchdog terminalStateLocked guard (#1830)
In routes.ts stuck-session-recovery-watchdog inner loop, check
`_ai1830.terminalStateLocked === true` from the loaded `s.adaptiveIntelligence`
before processing each session. If true, skip — finalization is in flight.

**Why:** persistTerminalOutcome() sets terminalStateLocked before committing;
watchdog was racing it.

## updateSessionPublicationState certified+failed guard (#1846)
In storage.ts `updateSessionPublicationState`, if `publicationState="certified"`,
do a DB pre-read to check session status. Throw if status="failed" to prevent
the forbidden certified+failed combination.

## Direction consistency scoring fix (#1834)
In score-track2.ts, track `scoreableDirections[]` separately from `directions[]`.
Exclude runs where `publicationState==="failed"` or `==="withheld"` from the
scoreable set. `numberOfUniqueRecommendations` uses scoreableDirections.

## Data quality gate wiring (#1829)
In collect-track2.ts `all-resonance` mode, after all sessions complete, run
`npx tsx scripts/benchmarks/competitive/data-quality-gate.ts` via execSync.
Uses `cwd: process.cwd()` (not __dirname — package is ESM, __dirname unavailable).
