---
name: Rescue path bypasses synthesizeFinalAnswer
description: RESCUE_PATH_PROMOTED takes a shortcut that skips synthesizeFinalAnswer; two structural fragility patterns remain even after BUG-16/20 sharpening fix.
---

# Rescue Path Structural Fragility

## Rule 1 — Fire-and-forget infra-fail on the rescue path

Any infrastructure failure that occurs *inside* the rescue rung of `finalization-gate.ts` (e.g. the DB write for synthesised output throwing) has no retry and no recovery signal. The session can complete from the rescue side while the synthesised output silently fails to persist — producing a `completed` session with no output. This is a narrow but real window.

**Why:** `RESCUE_PATH_PROMOTED` promotes the last `phase_passed` audit-log body directly to `synthesized_output`, bypassing `synthesizeFinalAnswer` entirely. Any retry/recovery logic inside `synthesizeFinalAnswer` is never reached.

**How to apply:** Any retry or persistence logic that must cover rescue-path sessions must be placed at the terminal closure layer (`session-finalization-pipeline.ts` or equivalent), not inside `synthesizeFinalAnswer`. Test with DB-error injection at the rescue rung write.

## Rule 2 — Non-blocking sharpening has a silent fallback

The language sharpening applied to rescued output in `finalization-gate.ts` (BUG-16/20 fix) is wrapped in a try/catch that silently falls back to the unsharpen body on any failure. This is intentional — a sharpening bug should not take down a rescue — but it means a regression in `applyFinalLanguageSharpening` will degrade rescued output quality with only a warning-level log signal.

**Why:** The fallback is load-bearing for rescue reliability. But it creates a blind spot: sharpening regressions are invisible in production unless you specifically monitor rescued sessions' output quality.

**How to apply:** When changing `applyFinalLanguageSharpening` or `resolveRouteFamily`, test with sharpening-failure injection on rescue-path sessions specifically to confirm the fallback behaves as intended and the warning is emitted.

## Rule 3 — Fire-and-forget audit emits inside synthesizeFinalAnswer are never called on rescue path

**Rule:** Instrumentation placed inside `synthesizeFinalAnswer` (e.g. `_emitPromptCompositionManifest`) is never invoked for rescue-path sessions.

**Why:** Same bypass as above — rescue path skips `synthesizeFinalAnswer` entirely.

**How to apply:** Any instrumentation that must also cover rescue-path sessions goes at the finalization layer, not inside `synthesizeFinalAnswer`.

**Observed:** Session `completed_with_errors` via `RESCUE_PATH_PROMOTED` had synth_len > 0 but zero `prompt_composition_manifest` or `synthesis_arbitration_trace` audit entries.
