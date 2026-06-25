---
name: resonance-040-recursion-rules
description: Load when evaluating whether a task is within its own scope, preventing recursive scope expansion, or enforcing literal task execution.
---

# RESONANCE Recursion Rules

## Purpose
Prevents tasks from recursively expanding their own scope — the failure mode where a task to "fix X" becomes a task to "rewrite the entire subsystem."

## When To Invoke
- When the implementation plan starts expanding beyond the task description
- When finding new bugs during a fix creates pressure to fix them all now
- When a "quick cleanup" is tempting during a focused task

## When Not To Invoke
- For scope questions at task assignment time (that is planning, not recursion prevention)

## Required Reading Before Action
- `.agents/memory/no-partial-tasks.md` — complete what is asked, not more
- `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md` — Article II

## Relevant Files To Inspect
- N/A — this is a process skill

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | None — recursion rules govern scope, not files |
| SAFE TO MODIFY | None beyond the task scope |
| READ ONLY | All files |
| REQUIRES HUMAN APPROVAL | Any expansion of task scope beyond what is written |

## Core Invariants
1. Do EXACTLY what the task says — nothing more, nothing less
2. When asked to process a defined set, EVERY item must be processed (no early stopping)
3. New bugs found during a task → record in "Future Task Discoveries" → do NOT fix them
4. Grepping instead of reading all items, or stopping after the first batch, is a failure mode
5. Scope creep disguised as "helpfulness" is still scope creep

## The Specific Failure Mode
When processing a defined list (e.g., "update these 50 skill files"), common failures are:
- Stopping after processing 20 and claiming done
- Processing only the "interesting" items
- Partially implementing an item and calling it complete

Every item in a defined set must be fully processed.

## Downstream Consumers
- **Task approval** — scope violations appear in the branch contamination check
- **Future tasks** — scope creep contaminates the branch with unrelated changes
- **Budget** — unnecessary scope expansion wastes time and compute

## Required Search Procedure
```bash
# Confirm full scope understood before starting
# Re-read the task assignment carefully

# After implementation — check no out-of-scope files modified
git diff --name-only main...HEAD
```

## Implementation Rules
- Read the entire task before deciding scope
- If uncertain whether X is in scope: err on the side of NOT doing X
- New bugs → Future Task Discoveries section of completion report
- Complete the full defined set — no partial completion without explicit blocker

## Verification Hierarchy
```
Level 1 — SCOPE AUDIT: git diff --name-only main...HEAD → only owned files
Level 2 — COMPLETENESS CHECK: Every item in the defined set processed
Level 3 — FUTURE DISCOVERIES: All out-of-scope bugs recorded, not fixed
Level 4 — N/A
Level 5 — N/A
Level 6 — N/A
Level 7 — N/A
Level 8 — COMPLETION REPORT: Document any deferred items explicitly
```

## Common Wrong Fixes

❌ **Processing half a task set and claiming completion**
If the task says "update all 50 skill files," completing 25 and claiming done is a failure. The task defines the set. The agent must complete the full set.

❌ **Fixing related bugs found during a task**
When bug B is found while fixing bug A, it is tempting to fix both. This contaminates the branch. Record B in Future Task Discoveries — do not fix it.

❌ **"Improving" nearby code while fixing the targeted bug**
Every unnecessary change is a risk. The change might be correct and helpful in isolation, but it contaminates the PR with unrelated modifications and hides the bug fix in a larger diff.

❌ **Interpreting "fix X" as "refactor X"**
A fix is a minimal correct change. A refactor is a structural improvement. They are different tasks. Fix the bug. File the refactor separately.

❌ **Claiming the task is done when one item is missing due to "complexity"**
If one item in the defined set is genuinely blocked, document the blocker explicitly and deliver a PARTIAL verdict. Do not claim COMPLETE with a missing item.

## Forbidden Shortcuts
- Do not stop early on a defined set
- Do not fix out-of-scope bugs inline

## Completion Checklist
- [ ] Full defined set processed (no early stopping)
- [ ] No out-of-scope changes made
- [ ] New bugs recorded in Future Task Discoveries, not fixed
- [ ] Branch contamination check shows only owned files

## Completion Report Requirements
Document if any items in the defined set were deferred and why.
