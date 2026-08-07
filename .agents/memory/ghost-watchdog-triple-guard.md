---
name: Ghost watchdog triple-guard pattern (D-5)
description: SQL filter + per-candidate re-read + post-write conditional credit restoration prevents double-refund
---

# Ghost watchdog triple-guard pattern (D-5 repair)

## The rule
Three guards are required in the ghost session watchdog to prevent false positives and double-credits:

**Guard 1 — SQL pre-filter**: Add `(adaptive_intelligence ->> 'terminalStateLocked') IS DISTINCT FROM 'true'` to the candidate query WHERE clause. CPA writes `terminalStateLocked=true` to the AI blob BEFORE the status row changes, so there is a brief window where status=`in_progress` but session is already locked.

**Guard 2 — per-candidate re-read**: At the top of the for-loop body, re-read the session via `storage.getSession(s.id)`. If `freshRow.status !== "in_progress"` OR `freshAI.terminalStateLocked === true`, emit `ghost_candidate_stale_skipped` audit event and `continue`.

**Guard 3 — post-write conditional credit restoration**: After the `mid_run_stalled` terminal write, re-read the session. Credit restoration fires ONLY when `freshRow.status !== "in_progress" && terminalStateLocked === true && publicationState === "withheld" || "failed"`. If this condition is NOT met, emit `ghost_credit_restoration_suppressed` and continue.

## Why
Without guards 2 and 3, a race between CPA finalization and the ghost watchdog produced double credit restoration: the watchdog classified the session as stalled (stale candidate list), wrote a failed terminal record, then restored credits — even though CPA had already written an advisory terminal record and would later attempt its own credit path.

## How to apply
All three guards must be maintained together. Removing any one creates the double-refund window.
