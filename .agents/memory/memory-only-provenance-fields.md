---
name: Six provenance fields — FIXED, all persisted
description: FIXED — all 6 provenance fields now persisted in persist-terminal-outcome.ts; invariant for new provenance fields.
---

## FIXED

All 6 provenance fields are now persisted in `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` as part of the atomic terminal write (lines 750–757, 1640–1685, 2028–2033).

## The Six Fields

1. `synthesisRoute` — which synthesis ladder rung succeeded (primary/retry/reduced/fallback/failsafe/rescue)
2. `recommendationDirection` — direction of the recommendation (pro/con/balanced)
3. `recommendationStrength` — confidence magnitude of recommendation
4. `recommendationPosition` — output position
5. `advisoryRecoveryTriggered` — whether advisory recovery replaced primary synthesis
6. `publicationRecoveryTriggered` — whether publication recovery path was invoked

## Invariant

Any new provenance field added to the synthesis or recovery pipeline MUST be persisted in **all outcome branches** in `persist-terminal-outcome.ts`. Adding it to only one branch (e.g., only the certified path) leaves it null for advisory/withheld outcomes — defeating the purpose.

## Why This Matters

Without these fields, it is impossible to distinguish primary synthesis advisory vs. recovery-path advisory, genuine direction flips vs. synthesis fallback artifacts, or route variance vs. synthesis variance as causes of publication state changes. Root-cause diagnosis for benchmark findings depends on these fields being reliably present in every outcome.
