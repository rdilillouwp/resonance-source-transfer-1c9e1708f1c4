---
name: Watchdog static-check vs unit-test conflict resolution
description: When a watchdog-path-verify.ts STATIC check contradicts a unit test with a Task# citation, the unit test is authoritative.
---

## Rule
When `scripts/watchdog-path-verify.ts` STATIC checks conflict with unit tests that carry an explicit Task# citation, the **unit tests win**. The watchdog static checks must be updated to match the unit test specification, not the other way around.

## Context that led to this rule
The implementation package added `watchdog-path-verify.ts` STATIC-1 ("must call markSessionFailedWithRetry") and STATIC-4 ("audit must be fire-and-forget .catch(() => {})") that directly contradicted `tests/unit/watchdog-publication-closure-1630.test.ts` (Task #1716) which:
- Explicitly asserted `db.transaction` (not markSessionFailedWithRetry)  
- Explicitly asserted `.not.toContain(".catch(() => {})")` (no fire-and-forget)
- Provided a technical rationale: "markSessionFailedWithRetry is NOT called from inside cleanupStaleSessions because nested transactions require savepoints"

**Why:** Unit tests with Task# citations document intentional design decisions made during development. Static scripts are often written to match an *intended* implementation that may differ from the *actual* implementation. Trust the tests.

## How to apply
When a static check and unit test disagree:
1. Read the unit test comments for Task# references and technical rationale
2. Update the static check's pattern to match what the unit tests assert
3. Restore the production code to match the unit test expectations
4. Re-run both the static check and unit tests to confirm both pass
