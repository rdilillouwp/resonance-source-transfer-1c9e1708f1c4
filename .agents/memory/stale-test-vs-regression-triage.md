---
name: Stale-test vs runtime-regression triage method
description: How to tell a failing test is testing removed/superseded behavior rather than flagging a real bug, before reporting it as a bug.
---

When a unit test fails during a sweep, before concluding it's a code regression: search the runtime file near the relevant logic for a comment referencing a Task number ("Task #NNNN — ..."). Several genuine behavior changes in this codebase are intentionally documented inline (e.g. unifying two output headers into one, making a previously-conditional code path fire universally). A failing test that contradicts such a documented, intentional change is a stale test, not a bug — the test just wasn't updated when the behavior changed.

Also check argument order/count carefully when a test injects a mock into a multi-parameter function — an off-by-one positional argument (mock landing in the wrong parameter slot) produces a failure that looks like a runtime bug but is actually a broken test call site.

**Why:** several sweep failures were initially suspicious-looking crashes/behavior mismatches that turned out to be either intentionally superseded assertions or test-side argument bugs, not runtime defects.

**How to apply:** grep the target function/module for "Task #" comments and check the test's call site argument order against the current function signature before writing up a failure as a confirmed bug.
