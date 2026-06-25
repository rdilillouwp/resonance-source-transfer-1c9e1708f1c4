---
name: resonance-039-error-recovery
description: Load when modifying error handling, fallback logic, crash recovery, or stuck session recovery.
---

# RESONANCE Error Recovery

## Purpose
Governs error handling and recovery: how errors propagate, how sessions recover from crashes, and how stuck sessions are handled.

## When To Invoke
- Modifying error handling in synthesis or finalization
- Adding new fallback paths
- Changing stuck session recovery or watchdog behavior
- Modifying crash recovery startup logic

## When Not To Invoke
- For error handling in non-runtime code paths

## Required Reading Before Action
- `.agents/memory/canned-envelope-resolver-normalization.md`
- `.agents/memory/rescue-path-emit-coverage.md`
- `.agents/memory/par-grief-session-fix.md`
- `resonance-engineering-os/03_ARCHITECTURE_HANDBOOK.md` — finalization gate risks

## Relevant Files To Inspect
- `server/lib/runtime/terminal-outcome/finalization-watchdog.ts` — stuck session detection
- `server/lib/runtime/finalization-gate.ts` — main finalization gate
- `server/lib/runtime/finalization-rescue.ts` — finalization error paths
- `server/routes.ts` — crash recovery startup logic

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | The specific error handling code being modified |
| SAFE TO MODIFY | Error log messages, fallback content templates |
| READ ONLY | `finalization-watchdog.ts` (modify only when watchdog task explicitly in scope) |
| REQUIRES HUMAN APPROVAL | Adding a new rescue path; changing watchdog behavior for `finalizing` sessions; changing crash recovery to touch `in_progress` sessions |

## Core Invariants
1. Canned-envelope: `synthesizedOutput` matching `isCannedNoUsableAnswerEnvelope` must be nulled to `_synthForCandidate` before gate/classifier/picker
2. Finalization claim is released on throw — stale reclaim called before every `_v2Persist` in `finalizationStallSweep`
3. Watchdog does NOT sweep `finalizing` status — sessions stuck in `finalizing` after crash require manual intervention
4. Crash-recovery cleanup must filter `AND s.status != 'in_progress'`
5. Rescue paths must call `validateAndGateOutput` — do not bypass

## Downstream Consumers
- **Session success rate** — recovery paths determine whether a session produces any output
- **User experience** — failed sessions with recovery are advisory; without recovery they are withheld
- **Operator debugging** — error paths must log enough to diagnose failures
- **Publication state integrity** — recovery paths must not corrupt publication state
- **Finalization watchdog** — monitors stuck sessions; its scope must not be expanded without review

## Required Search Procedure
```bash
# Confirm canned envelope normalization
grep -rn "isCannedNoUsableAnswerEnvelope\|_synthForCandidate" server/lib/runtime/ | head -10

# Confirm rescue paths call validateAndGateOutput
grep -rn "validateAndGateOutput\|RESCUE_PATH" server/lib/runtime/ | head -20

# Confirm crash recovery filter
grep -rn "in_progress" server/routes.ts | grep -i "cleanup\|recovery" | head -10
```

## Implementation Rules
- Never silently swallow exceptions in recovery paths — at minimum `console.error()`
- Recovery paths must not bypass the quality gate
- Fallback content must go through the sharpening pipeline where applicable
- Canned envelope must be normalized before any gate/classifier/picker is called

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Recovery path unit tests → all pass
Level 3 — INTEGRATION TESTS: Session with triggered recovery → correct outcome
Level 4 — REGRESSION TESTS: Test canned envelope normalized before gate; test rescue path calls validateAndGateOutput
Level 5 — GOLDEN CASES: Run rescue-path fixture golden cases
Level 6 — BENCHMARKS AFFECTED: Note if rescue path behavior changes (affects session success rate)
Level 7 — DOCUMENTATION: Update architecture handbook if new recovery path added
Level 8 — COMPLETION REPORT: Document all error recovery paths affected and their behavior
```

## Required Documentation Updates
- If new rescue path added, update architecture handbook recovery paths section

## Common Wrong Fixes

❌ **Canned envelope not normalized before gate**
This causes rescue paths to produce `withheld` output when usable content actually exists inside the canned envelope. The normalization must happen before the gate sees the candidate.

❌ **Rescue path bypassing `validateAndGateOutput`**
Rescue path content is just as likely to have quality issues as primary synthesis content. Skipping the gate for "emergency" fallback output is how low-quality output reaches users.

❌ **Silently catching exceptions in recovery and continuing**
Silent exception swallowing makes it impossible to diagnose why a session went to recovery. At minimum log the exception. Preferably emit an audit event.

❌ **Expanding watchdog sweep to include `finalizing` sessions**
Sessions stuck in `finalizing` may be mid-finalization on a crashed process. An automatic sweep that terminates them can corrupt publication state. Manual investigation is required.

❌ **Crash recovery cleanup not filtering `in_progress` sessions**
`in_progress` sessions are still running on startup (or being re-run). A cleanup query without the filter violates FK constraints and can corrupt live session state.

## Forbidden Shortcuts
- Do not bypass `validateAndGateOutput` on rescue paths
- Do not silently swallow exceptions in recovery paths

## Completion Checklist
- [ ] Canned envelope normalized before gate
- [ ] Rescue paths call `validateAndGateOutput`
- [ ] Crash recovery cleanup excludes `in_progress`
- [ ] No silent exception swallowing

## Completion Report Requirements
Document all error recovery paths affected and their behavior.
