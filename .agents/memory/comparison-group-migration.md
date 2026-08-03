---
name: Comparison-group executor migration
description: Task #2719 — comparison group inner loop migrated to runSessionToCompletion; what changed, invariants to maintain
---

## Rule
The comparison-group protocol-execution IIFE (routes.ts) now calls `runSessionToCompletion` with full `RunToCompletionOpts` — same executor used by the public IIFE and sequential paths.

## What changed
- Removed: 112-line direct `advanceSession` for-loop with inline `governorAdaptRoute` and feasibility checks
- Added: `_compRun` (runSessionToCompletion) with opts including imageData, rawUserPrompt, analysisType, invariantExtractMode="enabled", isEthicsRoute detection, governorAdaptOptions (tier/isDecisionSession/domainFamily/lowDepthEntry/complexityTier/activePhaseFamilies/isComposite/budgetAllocationRef-async)
- Removed: `failSession(currentSid, lastPhaseIndex, ...)` from outer catch (executor handles failures internally)
- Kept: post-loop objective scoring, writePostRunMemory, tryRefundComparisonGroup — unchanged

## Behavioral differences vs old loop
- Now gets expo hooks (convergence gate, pre-pub gate, disclosed uncertainties)
- Now gets ethics-hardlock preservation via isEthicsRoute + applyFinalizationGate skip
- Now gets explicit finalizeSession + applyFinalizationGate (old loop had neither)
- lowDepthEntry IS present (read from `detected.routeMutationLog`)
- No prePhaseGuard (comparison sessions don't need inactivity/override-breach checks)
- signal = undefined (comparison sessions have no cancellation mechanism)

**Why:** The for-loop was the last remaining user-facing session path not on the shared executor.

## How to apply
Any new execution bypass in the comparison-group handler must pass through `runSessionToCompletion` with full opts. The failSession-in-outer-catch pattern is intentionally removed; the executor owns failure handling.

## Audit baseline drift
The change removed 78 net lines from routes.ts. This requires:
1. Python shift of answer-discard-sites.json line numbers (entries with lines > 16816) by -78
2. `npx tsx scripts/audits/route-profile-precedence-scan.ts --write` to regenerate route-profile baseline
3. `npx tsx scripts/audits/answer-discard-sites-update-contexts.ts` to refresh contexts
