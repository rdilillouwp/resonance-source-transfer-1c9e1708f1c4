---
name: Expo-aware executor consolidation
description: RunToCompletionOpts interface, IIFE for-loop replacement pattern, and type pitfalls from the canonical executor consolidation.
---

## What was built

`RunToCompletionOpts` (exported from phase-controller.ts) threads all per-phase behaviors
into `runSessionToCompletion` / `runSessionToCompletionInner`:
- `imageData`, `attachmentDocumentId`, `rawUserPrompt`, `analysisType` → passthrough to advanceSession
- `governorAdaptOptions` → post-group governor adapt + invariant extraction block
- `prePhaseGuard` → called before each group dispatch; "abort" return hard-fails the session
- `onGroupHeartbeat` → fire-and-forget; called before each group dispatch
- `isEthicsRoute` → suppresses governorAdaptRoute + gates applyFinalizationGate
- `skipRouteAdaptation`, `invariantExtractMode` → adapter flags

## IIFE for-loop replacement pattern

The ~428-line legacy for-loop in the IIFE is now dead code, gated on
`!_sharedExecutorRan` which is ALWAYS false after the shared executor runs.
The executor call is in a `{ }` block immediately after the `try {` in the IIFE.

**Why:** Direct delete was risky (one massive old_string match on live code);
the `_sharedExecutorRan` flag approach allowed two small targeted edits.

**How to apply:** The dead legacy loop should be removed in a follow-up cleanup
task. Do NOT re-enable it for any reason — remove it entirely.

## Critical type pitfalls

1. `evaluateRouteAdaptationFeasibility` is in `session-execution-plan.ts`,
   NOT `execution-governor.ts`. Dynamic import must target the right module.

2. `governorAdaptOptions.activePhaseFamilies` must be `Set<PhaseFamily>` not
   `Set<string>`. `PhaseFamily` is imported from `decision-route-authority.ts`;
   it's already at the top-level import in phase-controller.ts.

3. `governorAdaptOptions.budgetAllocationRef()` must return
   `ExecutionBudgetAllocation | null | undefined`. The AI blob's `executionPlan`
   field is `unknown`; cast to `SessionExecutionPlan` first.

4. `governorAdaptOptions.complexityTier` must be typed as `ComplexityTier`, not
   `string`. Import `ComplexityTier` from execution-governor.ts.

## Sequential loop status

`runSequentialLoop` now calls `initExpoCaseFile` (fire-and-forget, featureFlag-gated)
at the start so sequential sessions are expo-manager-aware at init level.
Full migration (governor adapt, pre-phase guard, per-phase heartbeat) is deferred
to a follow-up task due to decision-route hard-restart complexity.

## Answer-discard baseline after ~263-line phase-controller + ~114-line routes.ts insertion

- Run `npx tsx scripts/audits/route-profile-precedence-scan.ts --write` first
- Then `npx tsx scripts/audits/answer-discard-sites-update-contexts.ts`
- For entries outside the ±40 window: Python remap lines[] by matching entry index
  (grep answer-discard-sites.json by proximity to unreviewed live line numbers)
- After remap: run update-contexts again to refresh context strings
