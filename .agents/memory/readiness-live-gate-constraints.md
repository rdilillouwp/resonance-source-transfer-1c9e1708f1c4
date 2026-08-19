---
name: Readiness live gate constraints
description: How to interpret and safely run managed live readiness gates with a bounded release canary.
---

# Readiness live gate environment constraints

## Rule
Background `nohup`+`disown` processes are unreliable (silent failure with empty logs), so use the managed `current-head-readiness` workflow for a formal live canary. Keep the release canary on its compact end-to-end smoke route; broader route coverage belongs in the separately authorized pilot. A liveness-healthy route whose observed throughput cannot fit the remaining budget must fail early and close through the canonical owner stop path. An absolute-wall timeout remains a real readiness failure, never an approval.

**Why:** The canary must reach a terminal publication before it can verify the finalization ledger hash, audit trail, and model attribution. Fresh phase heartbeats prove the process is alive; they do not prove it will finish in time. A broad decision route previously reached 31 of 33 phases while healthy yet exceeded 75 minutes; a compact factual canary proved the same authenticated publication path in about two minutes. Extending or bypassing the ceiling would hide a release-blocking completion defect.

**How to apply:**
1. Run the managed `current-head-readiness` workflow with the required injected admin credentials; it avoids ordinary shell limits and supplies its own isolated server.
2. On `CANARY_COMPLETION_BUDGET_EXHAUSTED` or an absolute timeout, inspect the manifest's completion-budget and cleanup evidence. Fix the route or execution/finalization path; do not raise the timeout as a substitute.
3. Treat `NOT_READY`, a missing deployment-approval receipt, or `release_gate: NOT_RUN` as a hard publishing block.
4. After a managed run, restart the normal application workflow and confirm it reports that application traffic is enabled.
