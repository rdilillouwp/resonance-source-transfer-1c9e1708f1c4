---
name: Isolated task agent scope-capture gap
description: Why mid-execution user instructions and gitignored deliverables from an isolated task agent can vanish with zero recoverable trace after merge.
---

Two independent facts compound into a structural data-loss risk whenever a project task
runs as an isolated task agent (separate Repl):

1. **No shared transcript.** The isolated agent's own chat session is never copied back
   to the main environment. Any instruction — including a scope change — given to it
   mid-execution exists only in that isolated session and is permanently inaccessible
   from main once the task merges.
2. **`.local/` is globally gitignored.** Task plan files (`.local/tasks/*.md`) and report
   deliverables (`.local/reports/*.md`) produced inside the isolated agent's own
   filesystem are never committed there either, so they do not survive the git-based
   merge back to main — only tracked files (e.g. `.agents/memory/*.md`, source code)
   come back. Verified directly: a completion commit's own message named its report
   `.local/reports/...` as its "only artifact," yet that file did not exist post-merge.

**Why:** `getProjectTask`/`updateProjectTask` expose only current-state (no revision
history), so nothing reconstructs a lost scope change even after the fact. There is also
no rule requiring an agent (main or isolated) to write a mid-execution scope change back
into the task's persisted description.

**How to apply:** If a user changes a task's scope after execution has started (main or
isolated), the agent must call `updateProjectTask` in that same turn to append the
change into the task's description — this is the only durable channel, since the
description lives in the platform's task system, not in gitignored `.local/` files.
When investigating "where did instruction X go" for any completed task, always check:
(a) was it isolated-task-agent executed (`Replit-Task-Id` trailer in the completion
commit), (b) does the referenced report/deliverable path actually exist post-merge, (c)
is there a transcript-time gap between the last main-session record and the completion
commit timestamp.
