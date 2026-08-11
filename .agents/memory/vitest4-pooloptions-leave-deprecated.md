---
name: Vitest 4 poolOptions deprecation — do NOT migrate to forks.singleFork
description: The deprecated poolOptions.forks.singleFork is silently ignored in Vitest 4, giving multi-fork behavior that avoids EnvironmentTeardownError. Migrating to forks.singleFork breaks the test suite.
---

## Rule
**Do not migrate** `vitest.shared.ts` from the deprecated `poolOptions: { forks: { singleFork: true } }` to the Vitest 4 style `forks: { singleFork: true }`.

## Why this matters
The deprecated `poolOptions` is silently ignored in Vitest 4 — tests run in **multi-fork** mode (multiple workers). This is the working state.

Migrating to the Vitest 4 `forks: { singleFork: true }` actually enables **single-fork** mode, where all test files share one worker process. In single-fork mode, fire-and-forget audit log promises from `finalization-gate.ts` rescue paths (e.g., `storage.createAuditLog(...).catch(() => console.warn(...))`) can fire their callbacks during the FINAL worker teardown — after all tests complete but before the RPC connection closes — causing:

```
EnvironmentTeardownError: [vitest-worker]: Closing rpc while "onUserConsoleLog" was pending
This error originated in "tests/unit/rescue-copout-gate.test.ts"
```

This causes vitest to exit with code 1 even though all 547 test files pass, breaking the `unit_tests` readiness gate.

## How to apply
- Leave the DEPRECATED warning in vitest output as-is — it is NOT a functional bug
- Do not "fix" the deprecation warning
- The real fix would be to eliminate fire-and-forget console.log patterns in production code under test, but that is a large refactor
- If vitest is upgraded to v5+, re-evaluate at that point
