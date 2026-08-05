---
name: Monotonicity-rescue ordering invariant
description: enforceFinalizationMonotonicity must run AFTER rescue observational events; pre-mono v2Pub capture required for RESCUE_PATH_PROMOTED
---

## Rule
`enforceFinalizationMonotonicity` in `finalization-gate.ts` MUST be placed **after** the rescue observational events block (rescue_why_logic_breach, rescue_quality_gate_breach) and **before** `const v2PubEffective`. Placing it before the rescue block prevents those events from firing because the block's `v2Pub === "withheld"` guard is already false.

**Why:** When monotonicity runs first and finds a prior advisory body (e.g. `synthesizedOutput`), it changes `v2Pub` from "withheld" to "advisory". The rescue observations block checks `v2Pub === "withheld"` as its entry guard — so it silently skips, and rescue_why_logic_breach / rescue_quality_gate_breach / RESCUE_PATH_PROMOTED are never emitted.

## _v2PubPreMono capture is required
Before the monotonicity block, capture `const _v2PubPreMono = v2Pub;`. The `RESCUE_PATH_PROMOTED` condition must use `_v2PubPreMono === "withheld"` (not `v2Pub === "withheld"`), because monotonicity may advance `v2Pub` to "advisory" before the emission check runs.

**How to apply:** Any new block inserted between the rescue observations and `v2PubEffective` that can mutate `v2Pub` must either (a) use `_v2PubPreMono` already in scope, or (b) add its own pre-mutation capture and update all downstream conditions accordingly.

## PilotGateResult.blockedBy field
`PilotGateResult` has a `blockedBy?: string` field. The strict `_invalidRun` gate (which fires before Gate 0) sets `blockedBy: "controlled_run_not_delivery_valid"` for any run where `controlled_valid !== true` OR pub is null/empty/withheld/failed. All three pilot gate test files test for this field.
