# RESONANCE Protocol — Task #598 / #650 Repair Report

**Date:** April 14, 2026  
**Status:** Merged & Complete  
**Test Suite:** 149 / 149 passing  
**TypeScript:** Clean (zero errors, `--skipLibCheck`)

---

## 1. Overview

This session addressed two related bodies of work:

- **Task #598 — Run Experience Overhaul**: Three spec-audit deviations in the wheel animation subsystem, synthesis pipeline, and visual timing constants.
- **Task #650 — Terminal Truth Contract Repair**: Two pre-existing contract violations that had been blocking code review across multiple prior iterations: the timing-lock ordering rule and the nested-object immutability contract.

---

## 2. Task #598 — Spec Deviations Fixed

### 2.1 Heartbeat Cycle Rate (Critical — Near-Invisible Pulse)

**File:** `client/src/components/resonance/wheelState.ts`

| | Before | After |
|---|---|---|
| Accumulator multiplier | `dt * 0.01` | `dt * 0.955` |
| Effective cycle | ~100 seconds | ~1.05 seconds |

The spec formula `sin(time * 0.006)` requires a ~1-second heartbeat cycle. The prior multiplier (`0.01`) produced a cycle approximately 100× too slow, rendering the pulse effectively invisible to users.

### 2.2 Visual Timing Constants

**File:** `client/src/components/resonance/wheelState.ts`

| Constant | Before | After | Spec |
|---|---|---|---|
| Transition burst window | 300 ms | 320 ms | `burstUntil = now + 320` |
| Sigil pulse interval | 500 ms | 350 ms | Spec range: 250–450 ms |

Both values were outside the spec-defined ranges, causing the ring animation to mis-time its burst flare and sigil pulse relative to phase transitions.

### 2.3 ADES Recovery Signal Threading

**Files:** `server/lib/runtime/final-answer-synthesizer.ts`, `server/lib/runtime/phase-controller.ts`, `server/lib/runtime/absolute-decision-enforcer.ts`

The `adesRecovery` signal produced by the Absolute Decision Enforcer was not being forwarded into the final synthesis call, meaning recovery context was silently dropped at the synthesis boundary.

**Changes applied:**

- `SynthesisInput` interface extended with `adesRecovery?: AdesRecoverySignal | null`
- `AdesRecoverySignal` imported from `absolute-decision-enforcer.ts`
- `phase-controller.ts` reads `adesRecovery` from `synthAIForTier.adesRecovery` at synthesis time and passes it into `synthesizeFinalAnswer()`

---

## 3. Task #650 — Terminal Truth Contract Repair

### 3.1 Timing Lock — Correct Write Ordering

**File:** `server/lib/runtime/phase-controller.ts`

The contract specifies this strict ordering of writes during session finalization:

```
snapshotStatus="pending"
  → session="completed"
    → snapshot BUILD (in-memory, no I/O)
      → IIFE advisory writes (SLFL, VPR, route-trace, convergence, deliveryState="complete")
        → snapshot PERSISTED  ← ABSOLUTE LAST WRITE
```

**Prior violation:** The snapshot was being persisted synchronously *before* `session="completed"`, and IIFE advisory writes (post-processing mutations) occurred *after* the snapshot was already in the database — creating a window where the truth record did not reflect the final advisory state.

**Fix applied:**

1. `updateSessionStatus("completed", -1)` moved to **before** the snapshot block.
2. The synchronous block now **builds** the snapshot in-memory (for forbidden-state detection) but does **not** persist it.
3. The IIFE end, after completing all advisory writes, performs the **atomic persistence** of the snapshot as the absolute final write.
4. `snapshotForbiddenStateHandled` flag added: if `ForbiddenStateError` is caught synchronously, the `DELIVERED_BUT_INCONSISTENT` snapshot is persisted immediately in the catch block, and the flag prevents the IIFE from attempting a duplicate creation.

**Concrete write order now enforced:**

```
snapshotStatus="pending"
updateSessionStatus("completed")
← synchronous snapshot BUILD only (no DB write) →
IIFE: SLFL write
IIFE: VPR write
IIFE: route-trace convergence write
IIFE: deliveryState="complete" write
IIFE: ← snapshot PERSIST (last DB write) →
IIFE: updateSnapshotStatus("created")
IIFE: emitCreated event
```

### 3.2 Nested-Object Immutability Contract

**File:** `server/lib/runtime/terminal-truth-snapshot.ts`

The contract requires that **any** attempt to mutate a `TerminalTruthSnapshot` — including calling mutating methods on nested arrays — must throw `TerminalTruthImmutationViolation`, not a native `TypeError`.

**Prior violation:** `createImmutableSnapshot` applied `deepFreeze` before Proxy-wrapping. JavaScript's Proxy invariant prohibits the `get` trap from returning a different value for properties that are both non-writable and non-configurable. A frozen array's elements are non-configurable, so the Proxy could not wrap nested arrays — meaning `snapshot.terminalWarnings.push(...)` threw a native `TypeError` (from `Object.freeze`) instead of the required custom error.

**Fix applied:**

- `deepFreeze` removed from `createImmutableSnapshot`. Only `structuredClone` is used (producing configurable properties that the Proxy can freely wrap).
- `MUTATING_ARRAY_METHODS` set added in `deepProxySnapshot`, covering all nine ECMAScript array-mutating methods: `push`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse`, `fill`, `copyWithin`.
- `deepProxySnapshot` `get` trap: when the accessed value is an Array and the property is in `MUTATING_ARRAY_METHODS`, a throwing function is returned that raises `TerminalTruthImmutationViolation` with `TERMINAL_TRUTH_IMMUTATION_VIOLATION` violation code before any mutation can reach the underlying data.
- The early-return for non-configurable properties removed (no longer needed; Proxy invariant no longer applies since the underlying object is not frozen).

**Design rationale** (documented in source):

> `deepFreeze` is intentionally NOT used — frozen (non-configurable/non-writable) own properties force the Proxy.get trap to return the same object reference, preventing the Proxy from wrapping nested values and causing nested-array mutation attempts to throw a generic `TypeError` instead of the required `TerminalTruthImmutationViolation`. The Proxy traps (`set`, `deleteProperty`) and the mutating-method interception in `deepProxySnapshot` provide complete mutation protection without relying on `Object.freeze`.

---

## 4. Housekeeping

- Removed stray file `attached_assets/Pasted-...validation_1776177425655.txt` (prompt artifact left from a prior session).

---

## 5. Files Modified

| File | Change Summary |
|---|---|
| `client/src/components/resonance/wheelState.ts` | Heartbeat multiplier, burst timer, sigil pulse interval |
| `client/src/components/resonance/ProtocolRing.tsx` | `pulseFactor` formula aligned to spec |
| `server/lib/runtime/final-answer-synthesizer.ts` | `adesRecovery` field added to `SynthesisInput`; `AdesRecoverySignal` imported |
| `server/lib/runtime/absolute-decision-enforcer.ts` | `adesRecovery` on enforcement result (already present; confirmed wired) |
| `server/lib/runtime/phase-controller.ts` | Timing lock reorder; `snapshotForbiddenStateHandled` flag; IIFE end persistence as last write; `adesRecovery` threading into `synthesizeFinalAnswer()` |
| `server/lib/runtime/terminal-truth-snapshot.ts` | `MUTATING_ARRAY_METHODS` set; `deepProxySnapshot` array interception; `createImmutableSnapshot` uses `structuredClone` only (no `deepFreeze`) |

---

## 6. Test Results

```
Test Files  2 passed (2)
Tests       149 passed (149)
Duration    2.42s
```

All 149 tests pass against the modified codebase. No regressions introduced.

---

## 7. TypeScript

```
npx tsc --noEmit --skipLibCheck
(no output — zero errors)
```

---

*Report generated: April 14, 2026*
