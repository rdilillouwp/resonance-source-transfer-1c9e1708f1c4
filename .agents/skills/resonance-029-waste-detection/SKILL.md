---
name: resonance-029-waste-detection
description: Load when identifying dead code, redundant logic, orphaned files, or unnecessary API calls that can be safely removed.
---

# RESONANCE Waste Detection

## Purpose
Governs systematic waste detection: identifying dead code, redundant logic, and orphaned files without opportunistically cleaning unrelated code.

## When To Invoke
- Task explicitly includes waste detection or dead code removal
- After a major refactor, to identify leftover code
- Reviewing whether a file or function is still used

## When Not To Invoke
- As an opportunistic cleanup during a bug fix (forbidden)
- During benchmark or test tasks

## Required Reading Before Action
- `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md` — Article II (No Opportunistic Cleanup)

## Relevant Files To Inspect
- These are **generated** during the audit — not pre-existing repo files:
  - `all_imports.txt` — generate with: `grep -rn "^import\|^export.*from" client/ server/ --include="*.ts" --include="*.tsx" > all_imports.txt`
  - `client_components_files.txt` — generate with: `find client/src/components -name "*.tsx" > client_components_files.txt`
  - `server_lib_files.txt` — generate with: `find server/lib -name "*.ts" > server_lib_files.txt`

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | Files being removed (when removal is authorized) |
| SAFE TO MODIFY | Removal of confirmed dead code within task scope |
| READ ONLY | Files that reference the code under review |
| REQUIRES HUMAN APPROVAL | Removing any file that touches patent-critical architecture; removing any benchmark script; removing any file that is dynamically imported |

## Core Invariants
1. Waste detection must be explicitly in scope — never opportunistic
2. Files that look unused may be dynamically imported or referenced via strings — confirm before removing
3. Benchmark scripts are intentionally separate from runtime — they are not "dead code" just because they are not imported by runtime
4. Patent materials in `patent/` and `PATENT_FILE_TODAY/` must not be treated as waste
5. After removal: `npx tsc --noEmit` exits 0 and tests pass

## Downstream Consumers
- **Build performance** — fewer files means faster builds
- **Codebase maintainability** — dead code confuses future agents
- **TypeScript imports** — removing a file breaks callers if not all references updated

## Required Search Procedure
```bash
# Find unused exports
grep -rn "export " server/lib/ | head -20

# Search for dynamic imports that might reference the file
grep -rn "import\(" server/ client/ | head -20

# Find files not referenced anywhere (static references only)
grep -rn "from.*filename" server/ client/ shared/ | head -20

# Confirm file is truly unused before removing
grep -rn "filename" server/ client/ shared/ | head -10
```

## Implementation Rules
- Only remove code that is explicitly in scope
- Verify removal does not break anything with `npx tsc --noEmit`
- Record newly discovered waste in "Future Task Discoveries" if not in scope to fix
- Always grep for dynamic imports before removing a file

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0 (after each removal)
Level 2 — UNIT TESTS: npx vitest run --config vitest.unit.config.ts → all pass
Level 3 — DYNAMIC IMPORT CHECK: grep for require() and import() of removed files
Level 4 — STRING REFERENCE CHECK: grep for filename as a string literal
Level 5 — N/A
Level 6 — N/A
Level 7 — DOCUMENTATION: Note removed files in completion report
Level 8 — COMPLETION REPORT: List every file removed, why confirmed unused, test result
```

## Common Wrong Fixes

❌ **Removing benchmark scripts thinking they are dead code**
Benchmark scripts in `scripts/benchmarks/` and `.local/` are not imported by runtime. They are production benchmark tools used manually. Removing them destroys the benchmarking capability.

❌ **Removing files that are dynamically imported**
`import('./some-module')` does not appear in static import analysis. A file that is dynamically imported has no static callers — but it has runtime callers. Static analysis cannot detect this.

❌ **Treating patent materials as waste**
`patent/`, `PATENT_FILE_TODAY/`, `patent-handoff/` are legal materials. They are not dead code.

❌ **Removing a file without checking for string-based references**
Some modules are loaded by filename string (e.g., plugin systems, dynamic require). A file referenced as `require(path.join(__dirname, moduleName))` has no static import that grep will find.

❌ **Removing code as part of a bug fix (opportunistic cleanup)**
Waste removal must be an explicit task. Doing it during a bug fix contaminates the branch with unrelated changes that may introduce their own bugs.

## Forbidden Shortcuts
- Do not remove files without verifying all import references (static and dynamic)
- Do not remove patent materials

## Completion Checklist
- [ ] Only in-scope waste removed
- [ ] `npx tsc --noEmit` exits 0 after removal
- [ ] Tests pass after removal
- [ ] Dynamic imports checked

## Completion Report Requirements
List every file removed, why it was confirmed unused, and test results after removal.
