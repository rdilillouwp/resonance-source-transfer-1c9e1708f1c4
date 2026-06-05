---
name: Six memory-only provenance fields
description: Six critical telemetry fields that are computed in-process and never persisted; permanently unrecoverable after session completion
---

## The Six Fields

1. `synthesisRoute` — which synthesis ladder rung succeeded (primary/retry/reduced/fallback/failsafe/rescue)
2. `recommendationDirection` — direction of the recommendation (pro/con/balanced)
3. `recommendationStrength` — confidence magnitude of recommendation
4. `recommendationPosition` — output position
5. `advisoryRecoveryTriggered` — whether advisory recovery replaced primary synthesis
6. `publicationRecoveryTriggered` — whether publication recovery path was invoked

## Status
All six are classified as `RECOLLECTION_REQUIRED` in `scripts/benchmarks/competitive/collect-track2.ts`. They are always null in benchmark captures.

## Why This Matters
Without these fields, it is UNPROVABLE to distinguish:
- Primary synthesis advisory vs. recovery-path advisory
- Genuine direction flip vs. synthesis fallback artifact
- Route variance vs. synthesis variance as cause of publication state changes

This makes root cause diagnosis for T2-A, T2-B, and T2-D findings UNPROVABLE_WITH_CURRENT_DATA.

## Fix
Persist all six in `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` as part of the atomic terminal write. Source fields from `final-answer-synthesizer.ts` (synthesisRoute, direction fields) and `decision-recovery.ts` (advisoryRecoveryTriggered).
