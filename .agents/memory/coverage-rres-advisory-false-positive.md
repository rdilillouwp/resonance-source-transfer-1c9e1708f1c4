---
name: Coverage route_required_enforcement_skipped false positive
description: computeAndPersistExecutionCoverage sometimes persists ec_rres=true before skip records are written, causing canonical-publication-decision.ts to force advisory for identical inputs
---

## The rule

`canonical-publication-decision.ts` previously had a line 324 check:
```ts
if (coverageForGate.route_required_enforcement_skipped && !forceDeg.force && !trustExtractionFailed) {
  forceDeg = { force: true, ... };
}
```
This was removed in Fix G (Task #1967). Do NOT re-add it.

**Why:**
`computeAndPersistExecutionCoverage` is called by the phase-controller before skip records for content-aware phase skips are written. When `ai.skipRecords` is empty or incomplete at that moment:
- `skippedRequired` includes phases that ARE in the route but NOT domain-excluded
- `route_required_enforcement_skipped = skippedRequired.length > 0` fires → persisted as TRUE
- `resolveCanonicalPublication` reads this from coverage → forced advisory via line 324

For certified sessions, skip records (reason=`domain_hard_exclusion`) were written BEFORE coverage was computed → phases land in `domainExcludedSet` → `skippedRequired = []` → `route_required_enforcement_skipped = false` → certified.

This created non-deterministic advisory/certified splits for identical inputs (grief-03, eth-02) depending on whether skip records were written before the coverage computation.

**How to apply:**
- If sessions with identical inputs inconsistently show `ec_rres=true` in some runs, the coverage-based forceDeg is the likely culprit.
- The terminal-state lock mechanism means `runFinalizationGate`'s `missingRequiredSkipRecords` setter at line 2787 of `finalization-gate.ts` has no practical effect on publication state (session is already locked by phase-controller's `writeCanonicalTerminalStatus` call). Do not rely on that setter to block certification.
- The correct guards for genuine missing coverage are: `isCertificationForbidden` (enforcement_coverage_ratio), `validateAndGateOutput`, `resolveTerminalOutcome`.

**Session terminal-state lock architecture:**
1. Phase-controller calls `resolveCanonicalPublication` → computes publication state
2. Phase-controller calls `writeCanonicalTerminalStatus` → `persistCanonicalTerminalState` → emits `v2_terminal_outcome_dispatched` → sets `terminalStateLocked=true`
3. `runFinalizationGate` runs AFTER → calls `persistCanonicalTerminalState` → finds `_preLocked=true` → **skips V2 dispatch** → prior publication state preserved
4. `finalization_gate_applied` audit log records `runFinalizationGate`'s computed result (which may differ from what was actually persisted due to the lock)

**Non-fixable remaining inconsistencies:**
- `adversarial_failure_unrepaired` (biz-01): LLM adversarial checker is non-deterministic; some runs flag unrepaired failures, others don't. No code fix — inherent stochasticity.
- rel-03 hardlock/advisory pattern: phase-controller sometimes triggers a hardlock path (input classified as insufficient/hardlock-worthy by LLM), then Bug-B rescue promotes to advisory. Withheld vs advisory depends on whether Bug-B fires.
