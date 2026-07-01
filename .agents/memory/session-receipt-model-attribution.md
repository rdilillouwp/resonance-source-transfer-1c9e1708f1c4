---
name: session-receipt model/provider attribution
description: The locked session receipt must derive actual model/provider only from phase_passed audit rows, never any row carrying details.model.
---

# Session-receipt model/provider attribution must filter to phase_passed

When building the locked per-session receipt (`writeSessionReceipt` in
`server/lib/runtime/terminal-truth-snapshot.ts`), the "actual model/provider that
produced the answer" and the per-phase model map must be derived **only** from
audit rows where `action === "phase_passed"`.

**Why:** Multiple audit actions carry `details.model` / `details.provider`, not
just phase completions — e.g. baseline probes (`baseline-runner.ts`), validator
rows, recovery/quality events. `logPhaseExecution` (`audit-logger.ts`) only emits
`phase_passed` when `result.status === "passed"`, and its `details.model` is the
post-failover model actually used. A naive "last audit row with a model" scan can
lock a non-answer-producing row as the answer producer — a North Star P1/P2
violation: the locked receipt would attest the wrong runtime cause. Caught by
architect review, not by tsc/tests (both loops compiled and the referencing unit
tests passed while the bug was live).

**How to apply:** Any code that reads model/provider from audit logs to attribute
the answer producer must `continue` unless `log.action === "phase_passed"`. The
last phase to pass is the synthesis/answer-producing phase, so a backward scan
over phase_passed rows yields the correct post-failover model. The cache-reuse
`phase_passed` row (phase-controller) has phaseId but no model, so a
`_rcStr(d.model)` presence check already excludes it — the action filter is the
part that excludes the *other* model-bearing actions.
