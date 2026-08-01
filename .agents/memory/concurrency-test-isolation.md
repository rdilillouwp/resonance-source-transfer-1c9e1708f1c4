---
name: Concurrency test isolation with _resetForTests
description: Any test file that exercises code paths using withConcurrencyThrottle or acquireProviderSlot must call _resetForTests() in beforeEach/afterEach to prevent slot leaks between tests.
---

## The rule

Import `_resetForTests` from `concurrency-throttle` and call it in both `beforeEach` and `afterEach`:

```typescript
import { _resetForTests } from "../../server/lib/runtime/concurrency-throttle";

beforeEach(() => { _resetForTests(); });
afterEach(() => { vi.restoreAllMocks(); _resetForTests(); });
```

**Why:** The concurrency-throttle module maintains global singleton state (`activeCount`, `_providerActive`, `_providerWaiters`). A timed-out or aborted test that calls `acquireProviderSlot` or `withConcurrencyThrottle` can leave an incremented `activeCount` even after `vi.restoreAllMocks()` — Vitest's mock cleanup doesn't touch these counters. Subsequent tests then observe incorrect saturation state or `await callStarted` style semaphores never resolve.

**How to apply:** Any test file that:
- Calls `runQuantitativeGroundingPhase`, `compressDecisionOutput`, `synthesizeFinalAnswer`, or any function that uses `withConcurrencyThrottle`
- Uses `acquireBatch` to simulate saturation
- Tests mid-flight abort behavior

Files already using this: `abort-signal-decision-compression.test.ts`, `abort-signal-qge.test.ts`, `scheduler-provider-first-e2e.test.ts`.
