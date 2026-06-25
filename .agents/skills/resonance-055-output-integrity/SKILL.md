---
name: resonance-055-output-integrity
description: Load when modifying the output integrity gate, advisory vocabulary enforcement, or any post-synthesis enforcement in server/lib/runtime/output/.
---

# RESONANCE Output Integrity Gate and Advisory Vocabulary

## Purpose
Governs the post-synthesis enforcement layer: `output-integrity-gate.ts` and `advisory-vocabulary.ts` enforce that output leaving the synthesis pipeline meets structural, quality, and vocabulary standards before it reaches the finalization gate.

## When To Invoke
- Modifying `output-integrity-gate.ts` or `advisory-vocabulary.ts`
- Adding new structural output requirements
- Changing what vocabulary is required or forbidden in advisory-state output
- Investigating why synthesized output fails the integrity check
- Adding any new file to `server/lib/runtime/output/`

## When Not To Invoke
- For finalization gate changes (see resonance-006) — this skill covers pre-finalization enforcement
- For PAR quality gate changes (see resonance-046) — PAR gate is route-specific; output integrity gate is universal

## Required Reading Before Action
- `.agents/memory/rescue-path-emit-coverage.md` — `validateAndGateOutput` (which calls this layer) now runs on ALL rescue paths
- `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md` — fail-closed rule

## Relevant Files To Inspect
- `server/lib/runtime/output/output-integrity-gate.ts` — validates output structure, mandatory fields, and banned patterns before finalization
- `server/lib/runtime/output/advisory-vocabulary.ts` — enforces that advisory-state output uses appropriate vocabulary (no false certainty, no false humility)

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `server/lib/runtime/output/output-integrity-gate.ts`, `server/lib/runtime/output/advisory-vocabulary.ts` |
| SAFE TO MODIFY | Vocabulary pattern additions, banned-language additions (with review) |
| READ ONLY | `server/lib/runtime/personal-advisory-quality-gate.ts` (PAR gate — a peer, not upstream) |
| REQUIRES HUMAN APPROVAL | Adding a new gate to the integrity check that blocks certified sessions; removing any existing check; changing what "passes" integrity |

## Core Invariants
1. Output integrity gate must fail-closed — exception → withheld (not advisory, not certified)
2. `validateAndGateOutput` must be called on ALL rescue paths — not just primary synthesis (see `rescue-path-emit-coverage.md`)
3. Advisory vocabulary enforcement must not block legitimate grief/personal advisory content that uses tentative language by design
4. Integrity gate runs BEFORE finalization gate — finalization gate must never see output that failed integrity
5. Banned language filter must not suppress legitimate hedging vocabulary in personal advisory sessions (see REFUSAL_PATTERNS pattern 11 scoping rule)

## Downstream Consumers
- **Finalization gate** — receives only output that passed integrity
- **Rescue paths** — must call `validateAndGateOutput` (and thus this gate) before emitting any content
- **PAR quality gate** — peer gate that runs on PAR-route output before integrity gate
- **Public output** — integrity gate is the last structured check before publication state is computed

## Required Search Procedure
```bash
# Confirm output integrity files exist
ls server/lib/runtime/output/output-integrity-gate.ts server/lib/runtime/output/advisory-vocabulary.ts

# Confirm fail-closed catch block
grep -n "catch" server/lib/runtime/output/output-integrity-gate.ts | head -10

# Confirm validateAndGateOutput called on rescue paths
grep -rn "validateAndGateOutput\|RESCUE_PATH" server/lib/runtime/ | head -20

# Confirm advisory vocabulary does not block grief/personal advisory content
grep -n "grief\|personal_advisory\|advisory_reflection" server/lib/runtime/output/advisory-vocabulary.ts | head -10
```

## Implementation Rules
- Every catch block in the integrity gate must produce `withheld` — not `advisory`, not `certified`
- New vocabulary rules must be tested against the known grief/personal advisory fixtures before adding
- New integrity checks that could affect certified sessions require human approval
- Do not add LLM calls to the integrity gate — it must be deterministic

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Integrity gate unit tests → all pass
Level 3 — INTEGRATION TESTS: Session through integrity gate → correct pass/fail
Level 4 — REGRESSION TESTS: Test exception → withheld; test PAR grief content → not blocked by vocabulary gate
Level 5 — GOLDEN CASES: Run integrity-sensitive golden cases
Level 6 — BENCHMARKS AFFECTED: Gate changes affect certified/advisory/withheld distribution
Level 7 — DOCUMENTATION: Update this skill if new integrity check added
Level 8 — COMPLETION REPORT: Document all new checks and their fail-closed behavior
```

## Common Wrong Fixes

❌ **Integrity gate catch block returning advisory**
Advisory is not the safe default for a gate error. `withheld` is. Advisory implies the content has value; a gate exception means we cannot confirm it does.

❌ **Adding an LLM call to the integrity gate**
The integrity gate must be deterministic. LLM-based checks introduce stochastic failure modes in a gate that is supposed to enforce structural requirements.

❌ **Advisory vocabulary gate blocking grief/personal advisory content**
Sessions on the `personal_advisory_reflection` route use tentative language by design. The vocabulary gate must have route-awareness — it must not flag "I'm not able to tell you when grief ends" as a refusal.

❌ **New integrity check without rescue path coverage**
If you add an integrity check, verify that `validateAndGateOutput` is still called on all rescue paths — not just primary synthesis. The rescue path coverage invariant applies to every new gate.

## Forbidden Shortcuts
- Do not add LLM calls to the integrity gate
- Do not return advisory from a catch block
- Do not add vocabulary rules without testing against PAR grief fixtures

## Completion Checklist
- [ ] All catch blocks produce withheld (not advisory)
- [ ] No LLM calls in integrity gate
- [ ] `validateAndGateOutput` still called on all rescue paths
- [ ] Advisory vocabulary gate not blocking legitimate PAR content
- [ ] `npx tsc --noEmit` exits 0

## Completion Report Requirements
Document all new integrity checks, confirm fail-closed behavior, and confirm rescue path coverage unchanged.
