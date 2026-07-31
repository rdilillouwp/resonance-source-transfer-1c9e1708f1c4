---
name: Finalization V2 collapse — permanent path enforcement
description: What was removed and why when collapsing normal-runtime V2 OFF branches from finalization-rescue, terminal-closure, terminal-authority, hardlock-manager, retry-manager
---

## Rule
All five finalization-layer files now have a single permanent path each. The OFF branches, shadow logs, and V1 legacy helpers are permanently gone. Any new code in these files must follow the same single-path pattern.

## What was removed per file
- **finalization-rescue.ts** — complete rewrite. CPA-only path (runCanonicalPublicationForSession). Removed: atomicFinalizeSession path, V2-only branch without CPA, all feature-flag guards.
- **terminal-closure.ts** — removed both `else` blocks (V2-OFF legacy markSessionFailedWithRetry / updateSessionStatus paths). Removed `isTerminalOutcomeV2Enabled` import.
- **terminal-authority.ts** — `enforceTerminalAuthority` is an unconditional no-op return. Removed: `hasCriticalFailure`, `forceAdvisoryMode`, `normalizeCertifiedOutput` private helpers + their imports (storage, TerminalAssessment, TerminalState, legacyWriteFinalizationStatusColumns, featureFlags).
- **hardlock-manager.ts** — removed V2-OFF else block. Removed `legacyWriteSessionStatusColumns` + `isTerminalOutcomeV2Enabled` imports.
- **retry-manager.ts** — removed CPA-V1=OFF shadow log + `status: "knowledge_gap"` early-exit return. Non-terminal signal is now unconditional.

## Why
Making the unconditional return (in terminal-authority.ts for example) without removing the now-dead code body causes TypeScript errors: the dead code references variables that TypeScript flags as possibly-undefined. Dead code must be physically deleted, not just made unreachable.

## How to apply
Any future collapse of a feature flag OFF branch: physically delete the else block AND any private functions that were only called from that else block AND their imports. Do not just add `return` before them.
