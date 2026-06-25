---
name: resonance-041-validation-gates
description: Load when modifying any quality or safety gate that determines whether output proceeds or is blocked.
---

# RESONANCE Validation Gates

## Purpose
Governs all quality and safety gates: what they check, how they must fail, and what happens on error.

## When To Invoke
- Adding a new validation gate
- Modifying an existing gate's pass/fail logic
- Changing what happens when a gate throws

## When Not To Invoke
- For pure data changes with no gate impact

## Required Reading Before Action
- `.agents/memory/exhaustive-audit-fixes.md` — fail-open gate patterns
- `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md` — fail-closed rule

## Relevant Files To Inspect
- `server/lib/runtime/finalization-gate.ts` — finalization gate (flat file at runtime root)
- `server/lib/runtime/finalization-rescue.ts` — finalization rescue paths (flat file at runtime root)
- `server/lib/runtime/adversarial-challenge.ts` — adversarial gate
- `server/lib/runtime/ades-containment.ts` — ADES delivery gate
- `shared/output-contract-gate.ts` — output contract gate

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | The specific gate file being modified |
| SAFE TO MODIFY | Gate threshold values (with review), gate error messages |
| READ ONLY | `shared/output-contract-gate.ts` (shared contract — must be coordinated) |
| REQUIRES HUMAN APPROVAL | Adding a new gate to the certification path; removing any existing gate; changing what "survives" means |

## Core Invariants
1. Every gate must fail-closed — exception → restrictive outcome (not pass)
2. `survivesChallenge` must be `=== true` — not `!== false` (null/undefined must not pass)
3. `validateAndGateOutput` must run on ALL rescue paths
4. Four-layer contract catch block: must set `certificationBlocked: true` when `_wouldCertify`
5. Evidence alignment gate error → `invalid_alignment` (not `repairable`)
6. LLM gates must not be used in certification gate (stochasticity — removed by design)

## Downstream Consumers
- **Publication state** — gates determine certified/advisory/withheld outcome
- **Certificate generation** — gates block certificate when they fail
- **Security** — adversarial gate blocks malicious content from being published
- **Quality** — quality gate blocks low-quality output from being published
- **Rescue paths** — validateAndGateOutput is the final gate before any content is published
- **Benchmarks** — gate pass rate is a quality signal

## Required Search Procedure
```bash
# Find all survivesChallenge checks
grep -rn "survivesChallenge" server/lib/runtime/ | head -20

# Find gate catch blocks — confirm they are fail-closed
grep -rn "catch.*gate\|gate.*catch" server/lib/runtime/ | head -20

# Confirm validateAndGateOutput on rescue paths
grep -rn "validateAndGateOutput\|RESCUE_PATH" server/lib/runtime/ | head -10

# Confirm no LLM gates in certification path
grep -rn "sem_val\|ec_rres\|isCertificationForbidden" server/lib/runtime/finalization-gate.ts | head -10
```

## Implementation Rules
- All gate catch blocks must produce restrictive outcomes
- `=== true` not `!== false` for all survival/pass checks
- Rescue paths must include gate validation
- New gates in the certification path require explicit human authorization

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Gate unit tests → all pass
Level 3 — INTEGRATION TESTS: Session through gate → correct outcome
Level 4 — REGRESSION TESTS: Test gate exception → restrictive outcome; test null input → restrictive outcome
Level 5 — GOLDEN CASES: Run certified/advisory/withheld golden cases
Level 6 — BENCHMARKS AFFECTED: Note if gate change affects certification rate
Level 7 — DOCUMENTATION: Update architecture handbook if new gate added to pipeline
Level 8 — COMPLETION REPORT: Document new gates and their fail-closed behavior
```

## Required Documentation Updates
- If new gate added to certification path, update architecture handbook

## Common Wrong Fixes

❌ **Gate that returns `true` on exception (fail-open)**
This is the most dangerous anti-pattern. A gate that passes when it throws means adversarial or low-quality content gets through when the gate errors. Always: `catch → return restrictiveOutcome`.

❌ **`!== false` pattern that passes on `null` or `undefined`**
`null !== false` is `true` in JavaScript. `undefined !== false` is `true`. These are not true. `=== true` is the only safe check for a survival condition.

❌ **Rescue path that skips `validateAndGateOutput`**
Rescue path content must be gated. Skipping the gate "because it's already fallback content" allows low-quality fallback to reach users.

❌ **Re-adding LLM gates to the certification path**
LLM gates were removed because they cause stochastic certification degradation — sessions that should be certified are randomly downgraded based on the LLM's varying output. Do not re-add.

❌ **New gate that passes when the gating function is undefined**
`if (gate && gate())` patterns pass when `gate` is undefined. The gate must always run or the path must explicitly fail-closed when the gate is unavailable.

## Forbidden Shortcuts
- Do not return `true` from a gate catch block
- Do not use `!== false` for survival checks

## Completion Checklist
- [ ] All gate catch blocks produce restrictive outcomes
- [ ] `=== true` used for survival checks
- [ ] Rescue paths include gate validation
- [ ] `npx tsc --noEmit` exits 0

## Completion Report Requirements
Document any new gates added and their fail-closed behavior.
