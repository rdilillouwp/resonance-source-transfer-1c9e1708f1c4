---
name: Decision-route lock-contention premature finalization
description: Why decision sessions (auto_run + main handler) used to get advisory fallback notices instead of real analysis
---

## The Rule
When diagnosing "advisory fallback notice instead of real analysis" on decision-route sessions, check for the lock-contention pattern in `runSequentialLoop` (server/routes.ts): two concurrent loop instances race; the losing instance must not set `coreFailed = true` or call finalization.

## Why
The `auto_run` endpoint (routes.ts ~line 8733) calls `runSequentialLoop` fire-and-forget on the same session that the main HTTP handler is also executing. Whichever loop loses the per-session lock (advanceSession returns `nextPhaseIndex === -1`) was incorrectly treating that as essential-core-phase failures, setting `coreFailed = true`, then triggering the "all remaining packaging phases blocked, terminating early" early-exit at phase_19 (which was also missing from `synthesisPhaseIds`). finalizeSession fired with 0 phase outputs → CANNED_ENVELOPE_AS_ADVISORY.

## How to Apply
Three guards were added to `runSequentialLoop` in server/routes.ts:
1. `synthesisPhaseIds` includes `phase_19` — prevents "all remaining blocked" exit on any route that ends with phase_19.
2. `isLockContention = nextPhaseIndex === -1 && !dependencyViolation && !hardlocked` — lock contention is not a phase failure; `coreFailed` must not be set for it.
3. `deferredToAutoRun = hadLockContention && completedPhaseIds.size === 0 && !coreFailed` — if the loop ran but completed nothing (pure lock-contention pass), skip all finalization; the owning loop handles it.

The sentinel value `nextPhaseIndex === -1` is set only in the lock-acquisition failure path of `advanceSession` (phase-controller.ts ~line 7528).
