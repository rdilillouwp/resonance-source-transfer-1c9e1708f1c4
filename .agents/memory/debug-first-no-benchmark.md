---
name: Debug first, never benchmark mid-task
description: Never run a benchmark without explicit user instruction. Fix everything first, then wait for the user to say run it.
---

**ABSOLUTE RULE: Never start a benchmark without the user explicitly saying to run it.**

Not when you think all fixes are done. Not when the task spec says "verify with benchmark." Not as the final step of a task. Only when the user tells you to run it.

When investigating bugs or completing a task:
1. Read the relevant source files
2. Trace the exact execution path in code
3. Identify the root cause from code alone
4. Fix it
5. Confirm all fixes are correct through code/tests
6. Stop. Tell the user what was done. Wait for them to say run the benchmark.

**Why:** Benchmarks consume real credits, take 15-90 minutes, and the user controls when they run. The user has a task queue and pending work — starting a benchmark mid-queue disrupts their workflow. This rule has been violated multiple times. It is non-negotiable.

**How to apply:** When you finish implementation work on a task that mentions a benchmark as a verification step, do NOT start the benchmark. Report what was done and stop. The user will initiate the benchmark when ready.
