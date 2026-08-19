---
name: Readiness live gate constraints
description: How to interpret and safely run the managed live readiness gates when a full canary outlives normal shell limits.
---

# Readiness live gate environment constraints

## Rule
Background `nohup`+`disown` processes are unreliable (silent failure with empty logs), so use the managed `current-head-readiness` workflow for a formal live canary. Its default decision-route prompt can create a 33-phase execution that remains liveness-healthy yet exceeds the canary's 75-minute absolute wall-clock ceiling. An absolute-wall timeout is a real readiness failure, never an approval.

**Why:** The canary must reach a terminal publication before it can verify the finalization ledger hash, audit trail, and model attribution. Fresh phase heartbeats prove the process is alive; they do not prove it will finish in time. Extending or bypassing the ceiling would hide a release-blocking completion defect.

**How to apply:**
1. Run the managed `current-head-readiness` workflow with the required injected admin credentials; it avoids ordinary shell limits and supplies its own isolated server.
2. On a canary timeout, inspect the canary manifest for phase completion, liveness, terminal state, and publication state. Fix the execution/finalization path or make the canary's route practical; do not raise the timeout as a substitute.
3. Treat `NOT_READY`, a missing deployment-approval receipt, or `release_gate: NOT_RUN` as a hard publishing block.
4. After a managed run, restart the normal application workflow and confirm it reports that application traffic is enabled.
