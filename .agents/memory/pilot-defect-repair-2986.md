---
name: Pilot-defect repair — session-2986 incident (D1–D5)
description: Root cause analysis and fix inventory for the 2026-08-04 pilot benchmark incident where session-2986 stuck in_progress for 24min; 5 defects confirmed.
---

## Root cause (D2)
`applyRouteAdaptation` in `route-detection.ts` re-sorted the unexecuted tail using
the global `ALL_PHASE_IDS` canonical order when inserting new phases. Inserting
`phase_9b` (canonical pos ~9) into a route that already had `phase_17` (canonical pos 17)
displaced `phase_17` from executor group index 5 to 8. The in-memory `groups` array
(built once from the initial route) then ran the wrong phase, synthesis phases
17/23/24 never executed, and the session stayed `in_progress` with no owner for 24 min.

## Fix inventory (all merged across two commits)

| Defect | File | What changed |
|--------|------|--------------|
| D2 root | `route-detection.ts:1111` | `applyRouteAdaptation` closing-segment semantic: splits tail into bodyTail (non-CLOSING_SEQUENCE) + closingTail (CLOSING_SEQUENCE, re-sorted canonically); `toInsert` inserted between them. Fixes route-frontier collapse WITHOUT breaking express-route escalation. |
| D2 cache | `phase-controller.ts` (3 sites) | `clearSessionCache(sessionId)` after every `updateSessionPhaseRoute` — expo, convergence, governor |
| D2 safety-net | `phase-controller.ts:~11635` | `integrityBreached` path calls `applyFinalizationGate(allowModelRecovery:false)` then falls back to `markSessionFailedWithRetry`; returns `finalized:true`; emits `integrity_breach_forced_terminalization` audit event |
| D4 | `routes.ts:924-936` | Timeout telemetry: replaced hardcoded `phaseIndex:0, completedPhases:[]` with live `_preSession.currentPhaseIndex` + `phaseRoute.slice(0,idx)`; same live index passed to `markSessionFailedWithRetry` |
| D1 | `benchmark-guards.ts` | `evaluatePilotGate` Gate 0 added: fails when `controlled_publication_state===null` or `collector_state==="timeout"\|"error"` while `controlled_valid===false` |
| D1 | `collect-control-pairs.ts` | `collector_state` populated from `ctrl.collection_error` pattern-match (`timeout\|timed.?out\|exceeded.*runtime\|WATCHDOG`) |

## Critical D2 invariant: closing-segment semantic
- `bodyTail = filteredTail.filter(id => !CLOSING_SEQUENCE_SET.has(id))` — preserves original order
- `closingTail = filteredTail.filter(...CLOSING_SEQUENCE...).sort(by CLOSING_SEQUENCE canonical order)` — re-sorted to ensure phase_23→phase_24 always correct
- Result: `[executedPrefix, bodyTail, toInsert, closingTail]`
- D2 invariant: `phase_17` (body) stays at its original executor group index; `phase_9b` (new) inserts before closing, not before `phase_17`
- Express-route invariant: on `[phase_1, phase_24]`, injected analysis phases land before `phase_24` (not after it)
- Recovery invariant: closingTail sorted canonically, so `phase_23→phase_24` correct even if route had them out of order

## Defects left as known structural issues (not causing stuck sessions)

**D3 — CPA ordering:** `persistCanonicalTerminalState` called without prior `decideCanonicalPublication`
on some non-CPA path. Guard at `storage.ts:4907` throws; advisory fallthrough catch rescues it.
Session-2985 delivered correctly. Structural issue only — does NOT cause stuck sessions.

**D5 — A3 rescue floor:** 414-char audit-log rescue body fails the 500-char minimum at
`finalization-gate.ts:971`. Session resolved to `knowledge_gap/withheld` (valid state).
Not causing stuck sessions.

## Answer-discard baseline maintenance (after D4 fix)
The D4 edit in routes.ts added 2 lines near line 924. All routes.ts `lines[]` entries
in `answer-discard-sites.json` with values > 924 must be shifted by +2. Python remap:
```python
for entry in data:
    if "routes.ts" in entry.get("file",""):
        entry["lines"] = [l+2 if l > 924 else l for l in entry.get("lines",[])]
```
Run `npx tsx scripts/audits/answer-discard-sites-update-contexts.ts` after.

## Regression tests added
- `tests/unit/route-frontier-preservation.test.ts` — 7 tests for append-only tail invariant
- `tests/unit/benchmark/pilot-gate-null-pubstate.test.ts` — 10 tests for Gate 0 (null pub state)
- `tests/unit/integrity-breach-forced-terminalization.test.ts` — 4 tests for D2 safety-net contract
