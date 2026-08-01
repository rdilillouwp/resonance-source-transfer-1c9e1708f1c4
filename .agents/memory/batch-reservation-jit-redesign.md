---
name: Batch reservation JIT redesign
description: runWithBatchReservation and runWithPartialBatchReservation no longer pre-reserve global slots. Batch tokens are soft ALS counters only; each model call acquires its global slot just-in-time.
---

## The rule

`runWithBatchReservation(n, sessionId, fn)` and `runWithPartialBatchReservation(n, sessionId, fn)` set an ALS batch-token context only. They do NOT pre-reserve global execution slots.

Each individual model call inside a batch acquires its global slot just-in-time via the provider-first `acquireProviderSlot → withConcurrencyThrottle` sequence.

**Why:** Pre-reserving N global slots then waiting for a provider slot held those N global slots idle while the provider queue was saturated, stranding capacity from other providers. JIT acquisition means only actively executing calls hold global slots.

## Observable changes from old behavior

- `getConcurrencyStats().active` does NOT rise when entering `runWithBatchReservation` (no pre-reservation).
- `runWithPartialBatchReservation` always delivers `Math.min(n, MAX_CONCURRENT)` slots, even under full global saturation. Under saturation, individual model calls queue at `withConcurrencyThrottle`, not at the batch level.
- `_batchSuccessCount` is always incremented (no saturation short-circuit).

## Test update pattern

Tests asserting OLD pre-reservation behavior must be updated:
- `parallelSlots === 0` under saturation → now `parallelSlots === Math.min(n, MAX_CONCURRENT)`
- `batchSuccessCount` unchanged under saturation → now always incremented
- `getConcurrencyStats().active` rises during reservation → now stays flat

Examples: `parallel-phase-dispatch.test.ts`, `parallel-group-dispatch.test.ts`.
