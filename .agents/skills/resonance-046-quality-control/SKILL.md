---
name: resonance-046-quality-control
description: Load when reviewing output quality requirements, quality gate configuration, or PAR quality enforcement.
---

# RESONANCE Quality Control

## Purpose
Governs output quality requirements: PAR quality gate, final language sharpening, and quality enforcement per route family.

## When To Invoke
- Modifying PAR quality gate behavior
- Adding quality enforcement for a new route family
- Investigating quality regressions in output
- Modifying the listicle detector

## When Not To Invoke
- For pure finalization gate changes with no quality gate involvement

## Required Reading Before Action
- `.agents/memory/par-synthesis-pipeline-deepdive.md`
- `.agents/memory/par-listicle-opener-gap.md`
- `.agents/memory/par-fallback-route-awareness.md`

## Relevant Files To Inspect
- `server/lib/runtime/personal-advisory-quality-gate.ts` — PAR quality gate
- `server/lib/runtime/final-language-sharpening.ts` — final language sharpening (contains `resolveRouteFamily`)
- `shared/refusal-patterns.ts`

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | PAR quality gate, final language sharpening (when quality task in scope) |
| SAFE TO MODIFY | Opener pattern additions, listicle header patterns |
| READ ONLY | `shared/refusal-patterns.ts` (SSOT — changes require SSOT process) |
| REQUIRES HUMAN APPROVAL | Changing the canonical shell structure; changing what counts as a "listicle opener"; changing directional recommendation requirement for binary career prompts |

## Core Invariants
1. Listicle detection runs before canonical shell fast-pass for PAR route
2. `FORBIDDEN_OPENER_PATTERNS` checked against first 400 chars for PAR
3. `FORBIDDEN_LISTICLE_HEADER_PATTERNS` are 10 specific headers — "Here are some X to consider" openers were a gap (fixed by `FORBIDDEN_OPENER_PATTERNS`)
4. Binary career decisions require directional recommendation — "I recommend X over Y" pattern
5. For new route family: update `resolveRouteFamily()` in sharpening or quality enforcement is silently disabled
6. PAR fallback builds advisory format using `routeFamily` parameter — `isQuestionBlindTask1282Fallback` excludes "## Advisory — Personal Reflection" return

## Downstream Consumers
- **PAR output quality** — quality gate is the primary defense against listicle and non-directional PAR output
- **User trust in personal advice** — PAR output quality directly affects whether users trust the advice
- **Benchmark T1 scores** — output quality is the primary Track 1 scoring dimension
- **Golden cases** — golden cases verify quality gate behavior for known fixture inputs
- **Final language sharpening** — `resolveRouteFamily()` determines which quality enforcement applies

## Required Search Procedure
```bash
# Confirm listicle detection runs before fast-pass
grep -rn "FORBIDDEN_LISTICLE_HEADER\|FORBIDDEN_OPENER_PATTERNS" server/lib/runtime/ | head -10

# Confirm resolveRouteFamily handles all route families
grep -rn "resolveRouteFamily\|personal_advisory_reflection\|decision_ethics" server/lib/runtime/ | head -15

# Confirm opener patterns check 400 chars
grep -rn "400\|first.*chars\|slice.*400" server/lib/runtime/ | grep -i "opener\|listicle" | head -5
```

## Implementation Rules
- New route families must be added to `resolveRouteFamily()` in sharpening
- Listicle check always runs before shell validation for PAR
- Binary career prompts: directional recommendation is required
- Opener patterns check first 400 chars only (for performance)

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Quality gate unit tests → all pass
Level 3 — INTEGRATION TESTS: PAR session → quality enforced
Level 4 — REGRESSION TESTS: Test listicle response caught; test directional recommendation enforced; test new route family gets correct sharpening
Level 5 — GOLDEN CASES: Run PAR golden cases
Level 6 — BENCHMARKS AFFECTED: Quality gate changes affect Track 1 scores — note non-comparability
Level 7 — DOCUMENTATION: Update route family list if new family added
Level 8 — COMPLETION REPORT: Document quality gate changes and route family coverage
```

## Required Documentation Updates
- Update route family list in manifest when new family added

## Common Wrong Fixes

❌ **Canonical shell fast-passing before listicle check for PAR**
The listicle check must run first. A response that passes the canonical shell format check but opens with "Here are some things to consider:" is still a listicle. Order matters: listicle → canonical shell.

❌ **New route family added to synthesizer but not to `resolveRouteFamily()`**
The new family silently falls through to "general" sharpening in `resolveRouteFamily()`, disabling all route-specific quality enforcement. The output looks valid in unit tests but fails quality checks in production.

❌ **Broadening opener pattern check beyond 400 chars**
Opener patterns are intentionally checked against only the first 400 chars for performance. Extending the check to the full output introduces latency.

❌ **Adding "Here are some" to FORBIDDEN_LISTICLE_HEADER_PATTERNS instead of FORBIDDEN_OPENER_PATTERNS**
`FORBIDDEN_LISTICLE_HEADER_PATTERNS` is for specific header strings. Generic opener phrases like "Here are some X to consider" belong in `FORBIDDEN_OPENER_PATTERNS` (checked against first 400 chars).

## Forbidden Shortcuts
- Do not fast-pass canonical shell before listicle check for PAR
- Do not add new route family without updating `resolveRouteFamily()`

## Completion Checklist
- [ ] New route families added to `resolveRouteFamily()`
- [ ] Listicle check runs before fast-pass for PAR
- [ ] Opener patterns check first 400 chars
- [ ] Binary career prompts produce directional output

## Completion Report Requirements
Document any quality gate changes and route family coverage updates.
