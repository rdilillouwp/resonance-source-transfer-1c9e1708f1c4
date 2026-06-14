---
name: Debug first, never benchmark mid-task
description: When investigating bugs, always read the code first. Never run a benchmark until every fix is confirmed correct through code reading alone.
---

When the user asks to investigate a bug or do a code search, the ONLY correct approach is:
1. Read the relevant source files
2. Trace the exact execution path in code
3. Identify the root cause from code alone
4. Fix it
5. Only run a benchmark ONCE after ALL fixes are confirmed correct — never between incremental fixes

**Why:** Benchmarks take 5-10 minutes per run, produce stochastic results, and running them before fixes are complete wastes hours. The user has stated this expectation explicitly and repeatedly.

**How to apply:** Any time there is a bug to investigate — grep the code, read the relevant files, trace the call stack. Do not run a benchmark to "see what happens." If you cannot determine the root cause from code alone, ask the user before running anything.

This preference has been violated multiple times across sessions. It must be treated as a hard rule.
