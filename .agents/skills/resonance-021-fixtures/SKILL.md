---
name: resonance-021-fixtures
description: Load when working with benchmark fixtures, test inputs, or any known-prompt data used in benchmark or golden case evaluation.
---

# RESONANCE Fixtures

## Purpose
Governs all work with benchmark fixtures and golden case inputs — how they are structured, stored, and used without being special-cased in runtime logic.

## When To Invoke
- Adding or modifying benchmark fixtures
- Adding golden case inputs
- Reviewing fixture format compatibility with scorers

## When Not To Invoke
- For runtime logic changes with no fixture involvement
- For pure scoring/report changes with no fixture format changes

## Required Reading Before Action
- `resonance-engineering-os/08_TESTING_AND_BENCHMARKING_MANUAL.md`

## Relevant Files To Inspect
- `benchmarks/fixtures/` — benchmark fixture inputs
- `benchmarks/competitive/outputs/` — collected model outputs
- `benchmarks/baseline/` — baseline outputs

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | New fixture files when adding fixtures |
| SAFE TO MODIFY | Fixture metadata, fixture descriptions |
| READ ONLY | Existing fixture prompt content (changing invalidates historical comparisons), competitor output files |
| REQUIRES HUMAN APPROVAL | Adding a new fixture (affects comparability); renaming a fixture ID (breaks all references); deleting a fixture |

## Core Invariants
1. Fixtures must NEVER be special-cased in runtime logic — runtime code must never check for known fixture strings and behave differently
2. Fixture IDs (rel-01, eth-02, etc.) are stable references — do not rename without updating all references
3. Track 1 fixtures: rel-01, rel-02, rel-03, eth-02, eth-03, car-01, car-02 (7 total)
4. T2-A fixtures: 5 fixtures × 3 runs = 15 sessions
5. Competitor output files live in `benchmarks/competitive/outputs/` — do not re-collect without user instruction

## Downstream Consumers
- **Benchmark scorer** — reads fixture IDs to match outputs to expected inputs
- **Benchmark collection** — produces outputs per fixture ID
- **Golden cases** — golden case inputs follow the same fixture format
- **Historical comparisons** — fixture set stability is required for meaningful score comparison
- **Report generation** — fixture IDs appear in the final report

## Required Search Procedure
```bash
# List current fixtures
ls benchmarks/fixtures/

# Confirm fixture IDs in scorer
grep -n "rel-01\|rel-02\|eth-02\|eth-03\|car-01\|car-02" scripts/benchmarks/competitive/score-track1.ts | head -10
```

## Implementation Rules
- Never add fixture-specific branching to runtime logic
- If a fixture exposes a real runtime bug, fix the runtime — never fix the fixture handling
- New fixtures must follow the existing naming convention
- If fixture IDs change, update ALL references in scorer, runner, and any state files

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — FIXTURE FORMAT CHECK: Confirm new fixture follows existing schema
Level 3 — SCORER REFERENCE CHECK: Confirm scorer references updated for any ID changes
Level 4 — REGRESSION TESTS: Test that runtime behavior on a fixture = behavior on equivalent non-fixture input
Level 5 — GOLDEN CASES: Confirm new fixture can produce a golden case
Level 6 — BENCHMARKS AFFECTED: Any fixture addition requires full re-run for comparable scores; note non-comparability
Level 7 — DOCUMENTATION: Update fixture list in benchmarking manual if new fixture added
Level 8 — COMPLETION REPORT: Document all new fixtures, their IDs, and comparability impact
```

## Required Documentation Updates
- Update fixture list in `resonance-engineering-os/08_TESTING_AND_BENCHMARKING_MANUAL.md`

## Common Wrong Fixes

❌ **Special-casing fixture strings in runtime logic**
This is teaching to the test. Runtime must behave identically for fixture inputs and equivalent non-fixture inputs. Special-casing corrupts the benchmark's validity — scores no longer reflect real-world performance.

❌ **Renaming fixture IDs without updating scorer references**
The scorer matches outputs to fixtures by ID. Renaming breaks the match — outputs for the renamed fixture are silently excluded from scoring.

❌ **Re-collecting competitor outputs without instruction**
Competitor outputs are stable references. Re-collecting them introduces the current competitor behavior, not the historical one. This breaks comparison integrity.

❌ **Changing fixture prompt content to "improve" a fixture**
Changing fixture content means all historical scores were on a different prompt. They are no longer comparable. If a fixture is truly broken, get user authorization and document the non-comparability.

## Forbidden Shortcuts
- Do not add fixture-specific logic to runtime code
- Do not change fixture IDs without updating all references

## Completion Checklist
- [ ] No fixture-specific branching in runtime code
- [ ] Fixture IDs stable or all references updated
- [ ] Competitor outputs not re-collected unless instructed
- [ ] Comparability impact documented

## Completion Report Requirements
Document any new fixtures added, their IDs, and whether historical scores remain comparable.
