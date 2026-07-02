---
name: QA subagent time budget
description: How to brief the resonance-057 independent QA subagent so it doesn't hit the platform workflow timeout
---

**Rule:** The independent QA reviewer subagent (resonance-057) will hit the platform's hard StartToClose timeout if briefed naively. The first attempt for a 9-file diff timed out and wrote nothing.

**Why:** tsc (~2–4 min) + a vitest shard (~2–3 min) + reading whole large files (routes.ts) serially exceeds the subagent workflow budget.

**How to apply:** In the QA brief, require: (1) launch tsc and the vitest shard as background bash jobs FIRST, collect from log files at the end; (2) review big files via `git diff -- <file>` hunks + ~30 lines context, full reads only for small files; (3) never run the full vitest suite (OOMs) — give the exact shard command; (4) when working directly on main, tell it `git diff main...HEAD` is empty and to use working-tree `git diff` instead; (5) list known pre-existing test failures with their exact error signature so it classifies rather than re-investigates.
