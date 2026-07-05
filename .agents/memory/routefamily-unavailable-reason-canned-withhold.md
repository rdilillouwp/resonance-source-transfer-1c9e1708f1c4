---
name: routeFamilyUnavailableReason must be stamped on every canned-withhold early-exit
description: TERMINALIZATION_GUARD (Task #1358) mis-terminalizes hard-withheld non-decision sessions to failed/failed if routeFamilyUnavailableReason is left unstamped
---

Any phase-controller early-exit that hard-withholds a session before route classification runs
(e.g. FAILED_PHASE_GATE's "no decision shape detected" canned-withhold path) MUST explicitly stamp
`routeFamilyUnavailableReason` with a reason string when `!lockedRouteFamily`, alongside whatever
`synthesisMs`/`synthesisStatus` skip-stamp it already writes.

**Why:** `finalization-gate.ts`'s `TERMINALIZATION_GUARD` treats a missing `routeFamily` AND a
missing `routeFamilyUnavailableReason` together as a fail-closed signal ("execution governor
bypassed") and unconditionally overrides the terminal write to `(failed, failed)` — even when the
correct outcome is a legitimate `(hardlocked, withheld)`. The guard has no way to distinguish
"routing was skipped for a valid reason" from "routing silently didn't happen." Only the presence
of `routeFamilyUnavailableReason` tells it the absence was intentional.

**How to apply:** whenever adding or modifying a canned/early-exit terminal path in
phase-controller.ts (or any code that writes a terminal outcome without going through normal
routing), check whether `_finalizeAdaptive.lockedRouteFamily` (or equivalent) is set. If not, stamp
`routeFamilyUnavailableReason` with a descriptive reason before finalizing. Verify by checking the
`TERMINALIZATION_GUARD` log line ends in `— OK` (not `[FAIL-CLOSED] ... overriding to failed`) for
that session in integration test output.
