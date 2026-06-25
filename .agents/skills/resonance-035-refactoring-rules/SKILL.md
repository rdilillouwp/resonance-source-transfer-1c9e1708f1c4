---
name: resonance-035-refactoring-rules
description: Load when planning or executing a refactor, rename, or structural reorganization of RESONANCE code.
---

# RESONANCE Refactoring Rules

## Purpose
Governs safe refactoring: what is allowed, what requires authorization, and how to verify a refactor is safe.

## When To Invoke
- Planning a refactor or rename
- Evaluating whether a cleanup is in scope
- Reorganizing module structure

## When Not To Invoke
- During bug fix tasks (opportunistic cleanup is forbidden)

## Required Reading Before Action
- `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md` — Articles II (No Opportunistic Cleanup), IV (Interface Contract)
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md` — Steps 3 (search all update sites) and 4 (determine ownership)

## Relevant Files To Inspect
- The specific files being refactored
- All callers of the code being renamed/moved

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | Files explicitly in the refactor scope |
| SAFE TO MODIFY | Caller files that import the renamed/moved export |
| READ ONLY | Files that are not in scope but may be affected |
| REQUIRES HUMAN APPROVAL | Any refactor that touches patent-critical architecture; any interface rename that affects the v1 enterprise API; any module reorganization that changes import paths for more than 20 files |

## Core Invariants
1. Refactors must be explicitly in scope — never opportunistic
2. Renaming an exported function requires updating all callers
3. Moving a file requires updating all imports
4. Changing an interface changes the contract — document before/after in Interface Contract Review
5. After any refactor: `npx tsc --noEmit` must exit 0
6. After any refactor: existing tests must still pass (do not delete failing tests)
7. Refactor must not change runtime behavior — structural change only

## Downstream Consumers
- **All callers of renamed/moved exports** — must be updated in the same PR
- **TypeScript import chains** — paths change when files move
- **Test files** — import references must be updated
- **v1 enterprise API** — any interface rename that affects the API response shape is a breaking change
- **Benchmark scripts** — if they import from refactored modules, update them

## Required Search Procedure
```bash
# Find all callers before renaming
grep -rn "functionName" server/ client/ shared/ | head -30

# Find all imports before moving
grep -rn "from.*filename" server/ client/ shared/ | head -30

# After refactor — confirm tsc
npx tsc --noEmit 2>&1 | head -20
```

## Implementation Rules
- Rename only what is explicitly authorized
- Update all callers in the same PR
- Verify `tsc --noEmit` exits 0
- Run full test suite after refactor
- Do not change runtime behavior during a refactor — if a refactor reveals a bug, file a separate task

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0 (primary verification for renames/moves)
Level 2 — OWNED UNIT TESTS: npx vitest run --config vitest.unit.config.ts → all pass
Level 3 — INTEGRATION TESTS: npx vitest run --config vitest.integration.config.ts → all pass
Level 4 — BEHAVIOR VERIFICATION: Confirm no runtime behavior changed (same inputs → same outputs)
Level 5 — GOLDEN CASES: If core runtime refactored → run all golden cases
Level 6 — BENCHMARKS AFFECTED: Only if refactor changes output shape
Level 7 — DOCUMENTATION: Update skill files if module structure changed
Level 8 — COMPLETION REPORT: Document scope of refactor and interface contract impact
```

## Required Documentation Updates
- Update import paths in skill files if module structure changed
- Document interface contract changes in completion report

## Common Wrong Fixes

❌ **Renaming a function without updating all callers**
TypeScript will catch this at compile time. But if any caller uses `as any` or `@ts-ignore`, the rename silently breaks that path. Always run grep before relying on TypeScript alone.

❌ **Moving a file without updating all imports**
Module resolution fails silently at runtime for dynamic imports. Static imports are caught by TypeScript. Dynamic imports (`import('./module')`) are not.

❌ **Refactoring during a bug fix (scope creep)**
Every change to a file during a bug fix that is not directly related to the fix contaminates the PR. If a refactor is needed, file a separate task.

❌ **"This refactor is safe — I'll just change it and see"**
Refactors that appear safe can break runtime behavior through subtle interface changes. Document before/after behavior explicitly before implementing.

❌ **Deleting a test that fails after refactor**
A test failing after refactor means the refactor changed behavior. Either the behavior change was intentional (document it) or the refactor has a bug (fix it). Never delete the test.

## Forbidden Shortcuts
- Do not refactor as part of a bug fix
- Do not skip caller/import search before renaming/moving

## Completion Checklist
- [ ] Refactor explicitly authorized in task
- [ ] All callers/imports updated
- [ ] `npx tsc --noEmit` exits 0
- [ ] Tests pass
- [ ] Runtime behavior unchanged

## Completion Report Requirements
Document scope of refactor, files changed, interface contract impact, and behavior change assessment.
