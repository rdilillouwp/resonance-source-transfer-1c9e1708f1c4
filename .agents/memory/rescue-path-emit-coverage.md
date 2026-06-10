---
name: Rescue path quality gate coverage
description: RESCUE_PATH_PROMOTED paths now apply validateAndGateOutput (BUG-007 fixed); three structural fragility patterns remain.
---

# Rescue Path Structural Fragility

## Rule 0 — validateAndGateOutput now applied on ALL rescue paths (BUG-007 FIXED)

`validateAndGateOutput` (full quality gate: refusal language, advisory structure, substance) now runs on every RESCUE_PATH_PROMOTED path BEFORE the audit event is emitted and before any promotion is finalized:
- `synthesis-recovery-ladder.ts`: async `_checkAndReturn` runs integrity gate then quality gate; withhold rejects the rung; quality gate errors are non-blocking (integrity gate alone accepts on throw); `userInput`/`routeFamily` thread through `SynthesisRecoveryInput`.
- `finalization-gate.ts` failed→advisory (line ~938): quality gate runs before `emitRescuePathPromoted`; withhold reverts `v2Pub` to `_v2PubBase` and skips the audit event.
- `finalization-gate.ts` withheld→advisory (line ~1420): `_foqgWithheldPromoApproved` flag blocks `v2PubEffective` from "advisory" when quality gate withholds.

Language sharpening (non-blocking) still runs after quality gate passes.

## Rule 1 — Fire-and-forget infra-fail on the rescue path

Any infrastructure failure inside the rescue rung (e.g. DB write for synthesised output throwing) has no retry and no recovery signal. The session can complete while the synthesised output silently fails to persist.

**Why:** `RESCUE_PATH_PROMOTED` promotes the last `phase_passed` audit-log body directly, bypassing `synthesizeFinalAnswer` entirely. Retry/recovery logic inside `synthesizeFinalAnswer` is never reached.

**How to apply:** Retry or persistence logic that must cover rescue-path sessions must be placed at the terminal closure layer, not inside `synthesizeFinalAnswer`.

## Rule 2 — Non-blocking sharpening has a silent fallback

Language sharpening applied to rescued output is wrapped in try/catch that silently falls back to the unsharpened body. Intentional for rescue reliability, but sharpening regressions degrade rescued output with only a warning-level log signal.

**How to apply:** When changing `applyFinalLanguageSharpening` or `resolveRouteFamily`, test with sharpening-failure injection on rescue-path sessions specifically.

## Rule 3 — Fire-and-forget audit emits inside synthesizeFinalAnswer are never called on rescue path

Instrumentation placed inside `synthesizeFinalAnswer` is never invoked for rescue-path sessions. Any instrumentation that must also cover rescue-path sessions goes at the finalization layer, not inside `synthesizeFinalAnswer`.
