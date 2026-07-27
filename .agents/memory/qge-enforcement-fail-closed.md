---
name: QGE enforcement fail-closed — CONFIRMED invariant
description: CONFIRMED — all three synthesis candidate paths are fail-closed; new paths must maintain this invariant; validator exceptions must set deliveryEligible:false.
---

## CONFIRMED

All three synthesis candidate paths are confirmed fail-closed. This is an invariant to maintain, not an open requirement.

## Rule

When a QGE artifact consumption gate is wired into the synthesis pipeline, it must be
**fail-closed on all three paths** where a synthesis candidate can be accepted:

1. **Primary synthesis path** — throw `[QGE-2391]` before `_synthSucceeded = true`
2. **Canned-envelope retry path** — same throw before `_synthSucceeded = true`
3. **R2 recovery-ladder path** — throw inside `if (_r2Result.recovered && _r2Result.recoveredBody)`
   so the outer `_r2Err` catch intercepts → falls through to emergency boilerplate

**Why:** A code reviewer will specifically test the recovery path. Audit-only
(non-throwing) enforcement on the recovery path is treated as a blocking finding.

## Fail-closed catch pattern

```typescript
} catch (_qgeErr: unknown) {
  // Fail-closed: validator exception means we cannot confirm artifact consumption.
  console.warn(`[QG][2391] Session ${sessionId}: consumption check threw — failing closed:`, ...);
  synthResult = { ...synthResult, deliveryEligible: false, qualityPass: false,
    synthesisFailureReason: "QGE artifact not consumed: validator_error" };
}
```

**Why:** A `catch` that only logs and continues is fail-open. If the validator throws
due to artifact shape drift or unexpected output type, the candidate must be rejected,
not silently passed.

## R2 recovery path throw

The R2 block is inside a `try { … } catch (_r2Err) { console.error(…non-fatal…) }`.
Throwing from inside the `if (_r2Result.recovered…)` block is caught by `_r2Err`,
which logs and falls through to emergency boilerplate — the non-compliant body is
never passed to `storage.updateSessionSynthesizedOutput`.

**How to apply:** Always add route-family + artifact-level guards before the throw
(same conditions as primary path), so sessions without a structured_model artifact
are unaffected.
