---
name: Session Expo Manager
description: Implementation details, integration points, and invariants for the SESSION_EXPO_MANAGER_V1 coordinator.
---

## What it is
A live coordination layer that sits between phase execution and synthesis in `runSessionToCompletionInner` (phase-controller.ts). It maintains a per-session case file in `adaptiveIntelligence._expoCase` JSONB (via `patchAdaptiveIntelligence`), dynamically extends the phase route through the governor, and enforces two convergence gates.

## Key files
- `server/lib/runtime/expo-manager-types.ts` — all TypeScript types (ExpoCaseFile, ExpoDiscovery, ExpoWorkItem, etc.)
- `server/lib/runtime/expo-manager.ts` — coordinator: `initExpoCaseFile`, `onGroupComplete`, `runConvergenceGate`, `getExpoCaseSummary`, `readExpoCaseFile`, `EXPO_MAX_ADDITIONAL_PHASES`
- `server/lib/runtime/feature-flags.ts` — `featureFlags.sessionExpoManagerV1` getter (SESSION_EXPO_MANAGER_V1=0 to kill)
- `tests/unit/runtime/expo-manager.test.ts` — 38 unit tests

## Integration points in phase-controller.ts
Three hook blocks, all non-fatal (catch → console.warn):
1. **Before the for loop** — setup vars (`_expoEnabled`, `_expoDynamicRoute`, `_expoCompletedPhaseIds`, `_expoGroupsDoneCount`, `_expoConvergenceRan`, `_expoTier`) + `initExpoCaseFile` call
2. **Inside the for loop, at loop start** — `_expoGroupsDoneCount++` (counts ALL iterations including skipped groups; required for the convergence gate condition)
3. **After `setImmediate` yield inside the for loop** — `onGroupComplete` call, route extension via `groups.push([pid])`, pre-synthesis convergence gate when `_expoGroupsDoneCount >= groups.length`
4. **After `finalizeSession`, before `applyFinalizationGate`** — pre-publication convergence gate, writes `expoBlockCertification` + `expoDisclosedUncertainties` to AI blob

## Anti-loop ceilings
- `EXPO_MAX_ADDITIONAL_PHASES = 8` — total additional phases per session
- `MAX_ADDITIONS_PER_PHASE = 3` — additions from one source phase
- `MAX_CONVERGENCE_GATE_INVOCATIONS = 2` — pre-synthesis convergence gate invocations

## Critical: `groups.push([pid])` works inside for...of
JavaScript Array Iterator reads `array.length` per step; newly pushed items ARE visited. This is how dynamic route extension works without a while loop.

## `_expoGroupsDoneCount` counts ALL groups (including skipped)
The counter is incremented at the very top of the for loop body, before the resume-skip `continue`. This is required so the convergence gate condition `_expoGroupsDoneCount >= groups.length` correctly fires when all currently-known groups are processed, even on resume (where early groups are skipped).

## Deferred (explicitly out of scope)
- Wiring `expoDisclosedUncertainties` into synthesis prose (final-answer-synthesizer.ts)
- Enforcing `expoBlockCertification` in finalization-gate.ts
- Reading actual phase output text for governor spine (currently passes userInput as proxy)

**Why:** Governor is the sole authority; expo manager never routes around it. Synthesis and finalization gate ownership is preserved. All expo failures are non-fatal.
