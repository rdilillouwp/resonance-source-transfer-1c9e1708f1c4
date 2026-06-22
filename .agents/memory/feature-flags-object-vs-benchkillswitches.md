---
name: feature-flags object vs benchKillSwitches
description: Two separate exported objects in feature-flags.ts; new flags must go in featureFlags, not benchKillSwitches
---

## Rule

New feature flags MUST be added to the `featureFlags` exported object in `server/lib/runtime/feature-flags.ts`, not to `benchKillSwitches`.

**Why:** Both are object literals with getter properties exported from the same file. TypeScript infers the type of `featureFlags` from the object literal; adding a getter to `benchKillSwitches` instead is structurally valid but the new getter won't be accessible as `featureFlags.X`. The TS error only surfaces at call sites (`Property 'X' does not exist on type '...'`), not at the object definition — so the mistake is easy to miss during review.

**How to apply:** When adding a new runtime flag:
1. Open `feature-flags.ts` and locate `export const featureFlags = {` (not `benchKillSwitches`).
2. Add the new getter before the closing `};` of `featureFlags`.
3. Run `npx tsc --noEmit` immediately after — if the flag is used anywhere, missing it in `featureFlags` will produce a clear `Property 'X' does not exist` error pointing to the call site.

`benchKillSwitches` is strictly for benchmark harness kill switches (disabling optimizations for A/B capture). It is NOT a place for runtime feature flags.
