---
name: resonance-003-phase-engine
description: Load when modifying phase dispatch, phase validation, phase results, the phase reuse cache, or anything that touches the multi-phase execution pipeline.
---

# RESONANCE Phase Engine

## Purpose
Governs all changes to phase dispatch, phase result handling, phase validation, and the phase reuse cache.

## When To Invoke
- Modifying phase dispatch logic in `server/routes.ts`
- Adding, removing, or reordering phases
- Changing phase validation or pass/fail logic
- Touching phase reuse cache (eviction, TTL, capacity)
- Changing ECPE behavior

## When Not To Invoke
- For synthesis-only changes that don't touch phase dispatch
- For finalization gate changes that don't read phase results

## Required Reading Before Action
- `resonance-engineering-os/03_ARCHITECTURE_HANDBOOK.md` — phase engine section
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md` — reasoning loop

## Relevant Files To Inspect
- `server/routes.ts` — primary phase dispatch (large file; targeted reads)
- `server/lib/runtime/feature-flags.ts` — phase-related kill switches
- `shared/phase-output-schema.ts` — phase output validation schema
- `shared/terminal-state.ts` — terminal states phases can produce
- ECPE pipeline hook (NEEDS CODEBASE CONFIRMATION — exact path in `server/lib/runtime/`)

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | Phase dispatch sections of `server/routes.ts`, phase reuse cache files, ECPE pipeline hook |
| SAFE TO MODIFY | Phase-level unit tests |
| READ ONLY | `shared/phase-output-schema.ts`, `shared/terminal-state.ts`, execution governor |
| REQUIRES HUMAN APPROVAL | Any change to phase count, phase ordering, or phase reuse cache TTL/capacity constants |

## Core Invariants
1. A phase must not be marked `phase_passed` with null output
2. ECPE exceptions must surface to adaptiveIntelligence — catch block patches `ecpePipelineError` flag + emits `ecpe_pipeline_exception` audit log
3. Phase reuse cache: `MAX_ENTRIES_PER_SESSION=50`, `CACHE_ENTRY_TTL_MS=4h`, LRU eviction before every write
4. `clearSessionCache()` called in `finalizeSession` — hardlocked/failed sessions may leak (known gap)
5. `PACKAGING_PHASE_IDS` from `./types` is `string[]` — use `.includes()` not `.has()`
6. Coverage is per-phase, not per-artifact

## Downstream Consumers
- **Synthesis pipeline** — consumes phase outputs to produce answer candidates
- **Finalization gate** — reads phase pass/fail results to compute publication state
- **Adaptive intelligence** — reads `ecpePipelineError` flag from ECPE catch block
- **Evidence engine** — ECPE evaluates evidence credibility per phase
- **Phase reuse cache** — stores phase results; TTL and capacity affect correctness
- **Audit logs** — phase events recorded for investigation trail
- **Benchmarks** — phase pass rate is a quality signal

## Required Search Procedure
```bash
# Confirm phase pass condition and null output guard
grep -n "phase_passed\|phase_failed\|output.*null\|null.*output" server/routes.ts | head -20

# Confirm ECPE catch block patches ecpePipelineError
grep -rn "ecpePipelineError\|ecpe_pipeline_exception" server/lib/runtime/ | head -10

# Confirm phase reuse cache constants
grep -rn "MAX_ENTRIES_PER_SESSION\|CACHE_ENTRY_TTL" server/lib/runtime/ | head -10

# Confirm PACKAGING_PHASE_IDS type
grep -n "PACKAGING_PHASE_IDS" server/ shared/ -r | head -5
```

## Implementation Rules
- Never mark a phase `phase_passed` unless `result.output !== null`
- Always ensure ECPE exceptions patch `ecpePipelineError` and emit `ecpe_pipeline_exception` audit log
- Phase budget is a hard ceiling — do not soft-bypass the execution governor
- When adding a new phase type, update phase output schema validation

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: npx vitest run --config vitest.unit.config.ts → all pass
Level 3 — INTEGRATION TESTS: npx vitest run --config vitest.integration.config.ts → all pass
Level 4 — REGRESSION TESTS: Test that phase with null output → phase_failed; ECPE exception → ecpePipelineError set
Level 5 — GOLDEN CASES: Run if phase dispatch changed
Level 6 — BENCHMARKS AFFECTED: Note if phase count or pass criteria changed (affects quality signal)
Level 7 — DOCUMENTATION: Update architecture handbook if new phase type added
Level 8 — COMPLETION REPORT: Document phase pass criteria changes and cache behavior
```

## Required Documentation Updates
- Update architecture handbook if adding a new phase type
- Document any new phase in the phase count context (time estimates depend on phase count)

## Common Wrong Fixes

❌ **Marking a phase passed when output is null to "unblock" synthesis**
Null output means the phase produced no usable content. Passing it produces synthesis with missing inputs. The correct fix is to handle the null output case in synthesis, not to pretend the phase passed.

❌ **Catching ECPE exceptions and continuing silently**
ECPE exceptions must surface to adaptiveIntelligence via `ecpePipelineError`. Swallowing them hides credibility gate failures that should affect publication state.

❌ **Bypassing the execution governor's phase budget**
"Adding a few extra calls when confidence is low" violates the hard budget ceiling. This produces unbounded execution time and cost.

❌ **Using `.has()` on PACKAGING_PHASE_IDS**
`PACKAGING_PHASE_IDS` is a `string[]`, not a `Set`. `.has()` will silently always return `false`.

❌ **Not clearing the phase reuse cache in finalizeSession for hardlocked sessions**
This is a known gap — but adding an ad hoc cache-clear in the wrong place can cause worse bugs. If addressing, follow the documented approach.

## Forbidden Shortcuts
- Do not add `if (result.output === null) return 'phase_passed'` logic
- Do not catch ECPE exceptions and continue silently
- Do not bypass the execution governor's phase budget

## Completion Checklist
- [ ] Phase pass/fail logic correct for null output case
- [ ] ECPE exceptions surface to adaptiveIntelligence
- [ ] Phase reuse cache eviction logic correct
- [ ] Phase budget respected
- [ ] `npx tsc --noEmit` exits 0

## Completion Report Requirements
Document any changes to phase pass criteria, ECPE exception handling, and their downstream impact on the finalization gate.
