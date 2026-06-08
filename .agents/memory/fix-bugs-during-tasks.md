---
name: Fix bugs found during task execution
description: Bugs or TS errors discovered during a task must be fixed, not deferred as out of scope
---
When a task agent encounters TypeScript errors, runtime bugs, or test failures caused by pre-existing defects:
- Fix them inline before continuing
- Do not defer because they were not in the original task scope
- If the fix is large (more than ~2 hours), fix what you can and create a follow-up task — but do not leave the codebase worse than you found it
**Why:** User explicitly stated that ignoring bugs because they are out of scope is not acceptable.
**How to apply:** During any task, if you find a bug or TS error, fix it. Then continue the task.
