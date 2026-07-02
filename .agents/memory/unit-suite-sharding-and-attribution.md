---
name: Unit suite sharding + pre-existing failure attribution
description: How to run the full 275-file vitest unit suite without OOM, and the methodology for attributing failures to main vs your diff.
---

# Running the full unit suite

The full `vitest.unit.config.ts` suite (~275 files) CANNOT run in one command in this environment — it OOMs (exit -1, or shard silently killed).

**Why:** container memory limit; vitest worker memory grows with file count.

**How to apply:**
- Split the file list into shards of ≤28 files: `split -n l/10 /tmp/unit-files.txt /tmp/ub-`
- Run each shard in FOREGROUND (`nohup`/`disown` background jobs are killed on agent session exit): `npx vitest run --config vitest.unit.config.ts --maxWorkers=2 $(cat /tmp/ub-XX | tr '\n' ' ')`
- Some shards OOM even at maxWorkers=1 — split those further (`split -n l/3`). Heavy files: public-answer-corruption-guard, watchdog-publication-closure.
- `npx tsc --noEmit` can exceed the 120s bash timeout; run it via the "typecheck" workflow + refresh_all_logs (FINISHED + no output = exit 0).

# Attributing failures: pre-existing vs your diff

Working tree is main + uncommitted changes, so `git diff main...HEAD` is EMPTY — use `git diff` / `git status --short`.

Per failing test file:
1. `grep` the test file for imports of / `readFileSync` reads of any file in your diff. No overlap → pre-existing.
2. For source-invariant tests that read server source (several read `server/routes.ts` as text and assert marker strings): check the asserted marker string against `git diff | grep <marker>` — if the string appears in neither added nor removed lines, you didn't touch it.

As of 2026-07 main has ~15 known-failing unit test files (~58 tests) — full list with counts in `.local/downloads/task-2233-completion-report.md` "Tests Run"; repair proposed as a follow-up task. Notable: terminal-state-vocabulary fails because it still expects the 3-state trio (grounded_certified never reflected); watchdog-publication-closure-1630 expects marker "runSequentialLoop.orchestration_cap_fallback" which no longer exists in routes.ts.

# Report accuracy lesson

Independent QA (resonance-057) caught a test-count claim ("19/19 with email coverage") that was wrong (file had 8 tests, no email coverage). **Why:** counts drifted between drafts. **How to apply:** before writing test counts into a completion report, re-run the exact file and copy the number from the vitest output of that run.
