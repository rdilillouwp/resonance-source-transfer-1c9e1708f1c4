---
name: Monotonicity hard-withheld synthesis fix
description: Fix for finalization-gate monotonicity incorrectly treating a hard-withheld synth body as a prior approved delivery, causing invalid publication-state/reason-code tuples.
---

## The Rule

When `isHardWithheld === true`, skip `session.synthesizedOutput` as a "prior delivery" source in the monotonicity enforcement block. A rejected candidate is never an approved delivery.

**Why:** The monotonicity block at finalization-gate.ts line ~2909 used `session.synthesizedOutput` unconditionally. For hard-withheld sessions, that body is the *rejected* candidate — treating it as a prior advisory delivery caused `v2Pub` to be mutated from `"withheld"` to `"advisory"` before the reason-code promotion guard ran.

**How to apply:** Any new synthesis-output source added to the monotonicity block must also be gated by `!isHardWithheld` (or equivalent) if the output represents a candidate that may be rejected.

## The Second Fix (reason-code promotion guard)

The promotion guard must compare against `_v2PubPreMono` (the pre-monotonicity snapshot), not against the post-mutation `v2Pub`.

**Why:** After Fix 1 was missing, monotonicity changed `v2Pub` from `"withheld"` to `"advisory"`, making the guard `v2PubEffective !== v2Pub` evaluate `"advisory" !== "advisory"` → false. `resolvedReasonCodeEffective` stayed at the withheld default (`"WITHHELD_EMPTY_OR_INVALID"`), causing the storage validator to reject the `(advisory, WITHHELD_EMPTY_OR_INVALID)` tuple.

**How to apply:** Capture `_v2PubPreMono = v2Pub` before the monotonicity block, then use `_v2PubPreMono` (not `v2Pub`) in all promotion guards.

## Test Body Constraint

The test body for hard-withheld PAR advisory recovery tests must satisfy the A3 PAR quality floor (`concrete_action` required element). Use a PAR-appropriate reflective body containing `"try to"` (matches `EXPLICIT_RECOMMENDATION_RX`), NOT a decision-format body with `concrete_action` in a list structure — the latter correctly fails the PAR quality floor because it's not reflective prose.
