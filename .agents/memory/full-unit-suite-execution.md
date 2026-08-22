---
name: Full unit suite execution in this environment
description: How to run the full 274-file vitest unit suite despite the 120s tool window and OOM kills, plus the known pre-existing failure set as of 2026-07-02.
---

## The rule
A single `npx vitest run --config vitest.unit.config.ts` cannot finish inside one tool call, and large runs get OOM/Napi-killed. Run the suite as **explicit sorted-file batches of ~13–28 files**, always redirecting to a log file (`> /tmp/x.log 2>&1`) so partial output survives a timeout. A single slow shard can exceed two minutes, so do not chain the entire suite behind one shell timeout; segment and resume by shard.

**Why:** the tool window kills the shell but leaves vitest running as an orphan; piping directly loses everything. Orphans also contend with the next run — check `ps aux | grep vitest` and kill leftovers before starting a new run.

## How to apply
- Build the batch list from `ls tests/unit/*.test.ts | sort`, then `sed -n 'A,Bp'` ranges.
- `patent-validation-*` suites contain pollUntilTerminal calls clamped to a 60s minimum ("safe minimum 60000ms") — run `patent-validation-hard-rules` alone, detached (`setsid nohup ... &`), and poll its log.
- `recovery-codes-security.test.ts` crashes the whole vitest process with a native `Napi::Error` abort (server/lib/auth native crypto) — any batch containing it dies without a summary. Run it last/alone and expect the abort; its 8 failures + crash are environment-level, pre-existing.
- Direct bash `npx tsc --noEmit` gets OOM-killed — use the `typecheck` workflow instead (zero output = exit 0).

## Triage method for failures found in a full run
For any failing suite not caused by your diff, two checks together are conclusive:
1. Re-run the suite with your feature kill switch env (failures persist ⇒ not your flag behavior).
2. Verify the suite's source module and its import chain are outside your diff (a purely additive feature-flags edit — 0 removed lines — does not count as contamination).

## Known pre-existing failing suites (as of 2026-07-02, ~44 tests)
synthesis-telemetry ×8, stop-ship-regression ×2 (stale resolveRouteFamily tests); personal-advisory-fallback ×6 (mock lacks storage.mergeRoutingDecisionTrace); personal-advisory-quality-gate-2010 B-6 ×1; output-integrity-gate ×3; prompt-composition-manifest-1769 ×6; resolve-canonical-route-authority ×2; provisional-baseline-fallback ×2; public-answer-corruption-guard ×2; retry-manager-transient-floor ×7–9 (stale vs 60s backoff floor); terminal-state-vocabulary ×2 (stale vs grounded_certified); watchdog-publication-closure-1630 ×1; recovery-codes-security ×8 + native abort.

## pkill self-kill trap
`pkill -f vitest` (or any pattern appearing literally in your own command line, e.g. `npx vitest` later in the same compound command) SIGTERMs your own bash tool session → exit 143 with no output. Kill orphans in a SEPARATE tool call from the launch, or skip the kill. A single-file vitest run finishes in ~2-5s foreground; the 120s window is only a problem for multi-file runs.
