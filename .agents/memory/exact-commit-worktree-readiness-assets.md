---
name: Exact-commit worktrees need ignored readiness assets
description: How to avoid false readiness failures when benchmarking from a detached exact-deployed-commit worktree.
---

An exact-commit detached worktree can be source-clean and still lack ignored files required by readiness tests. Before running the benchmark opening inspection, hydrate those test-only assets from the primary workspace while keeping them ignored and leaving the worktree source-clean.

**Why:** Some readiness tests depend on ignored live-session fixture bodies and generated publication files. A normal checkout may have them locally, while a new worktree contains only tracked files and fails the full unit gate even though its tracked source is identical.

**How to apply:** Inventory ignored dependencies used by the readiness suite, copy or link them into the detached worktree, verify the affected tests directly, and confirm `git status` remains clean before launching the benchmark. Preserve any failed pre-order evidence rather than deleting it.