---
name: Ghost watchdog triple-guard pattern (D-5 repair) + active-execution guard
description: SQL filter + per-candidate re-read + post-write conditional credit restoration + finalizationClaimedBy check + active-abort-controller guard
---

# Ghost watchdog guards

## The rule
Five guards are required in the ghost session watchdog to prevent false positives and double-credits:

**Guard 1 — SQL pre-filter**: Add `(adaptive_intelligence ->> 'terminalStateLocked') IS DISTINCT FROM 'true'` to the candidate query WHERE clause. CPA writes `terminalStateLocked=true` to the AI blob BEFORE the status row changes, so there is a brief window where status=`in_progress` but session is already locked.

**Guard 2 — per-candidate re-read**: At the top of the for-loop body, re-read the session via `storage.getSession(s.id)`. If `freshRow.status !== "in_progress"` OR `freshAI.terminalStateLocked === true`, emit `ghost_candidate_stale_skipped` audit event and `continue`.

**Guard 2b — finalizationClaimedBy check (D-5)**: In the D-5 guard (which checks whether the ghost watchdog or phase-controller won `tryClaimFinalization`), also check `freshAI.finalizationClaimedBy`. If it is set and not equal to the watchdog's claim ID, the watchdog lost the race and must abort. Emit `ghost_finalization_claimed_by_different` and `continue`. This prevents the 89ms race where phase-controller wins finalization but the D-5 guard fired first.

**Guard 2c — active abort controller guard**: Before writing a stalled-session terminal, call `getSessionAbortControllerCount(sessionId)`. If `> 0`, the session has an active phase-controller execution in flight. Emit `ghost_active_execution_skipped` audit event and `continue`. This prevents the watchdog from racing a live execution.

**Guard 3 — post-write conditional credit restoration**: After the `mid_run_stalled` terminal write, re-read the session. Credit restoration fires ONLY when `freshRow.status !== "in_progress" && terminalStateLocked === true && publicationState === "withheld" || "failed"`. If this condition is NOT met, emit `ghost_credit_restoration_suppressed` and continue.

## Why
Without guards 2b and 2c, a race between CPA finalization (or active phase execution) and the ghost watchdog produced:
- False termination of an active session (guard 2c defect — smoke session 34956: watchdog won `tryClaimFinalization` 89ms before phase-controller)
- Double credit restoration (guards 2/3 defect — CPA already wrote advisory terminal; watchdog wrote a second failed record)

## How to apply
All five guards must be maintained together. Removing any one creates a false-termination or double-refund window. Guard 2c (`getSessionAbortControllerCount`) requires importing from `session-execution-abort.ts`.
