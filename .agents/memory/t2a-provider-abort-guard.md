---
name: T2-A provider abort guard
description: Consecutive-failure abort added to modeT2ABatch — stops the run when providers are clearly down instead of grinding through all sessions.
---

## Rule
After 6 consecutive `pub=failed` sessions (= 2 full fixtures × 3 runs), `modeT2ABatch()` sets `providerAborted=true`, skips all remaining queued tasks, and exits with code 1.

**Why:** On 2026-06-16 a T2-A run that should have taken 30 minutes ran for 3h 5m because the collector had no abort logic. Providers (OpenAI + Anthropic) were timing out. All 15 sessions failed. The run produced zero usable data and wasted real credits and time. The abort gate would have killed it after biz-03 + rel-01 (6 failures, ~40 minutes in).

**How to apply:**
- The guard is in `T2A_CONSECUTIVE_FAIL_ABORT = 6` at the top of `modeT2ABatch()`.
- `consecutiveFailures` resets to 0 on any non-failed outcome (advisory, certified, withheld).
- `providerAborted` flag prevents new sessions from dispatching once the threshold is hit.
- Existing in-flight sessions (up to `CONCURRENCY` count) complete naturally — only new dispatches are blocked.
- Exit code 1 signals to CI / the caller that the run is invalid. Do not score an aborted run.

**Agent rule (non-negotiable):**
If the collector exits 1 with ABORT, stop immediately and tell the user — do NOT wipe the output dir and restart without explicit user instruction.
