---
name: Vanilla baseline system-prompt injection — recurrence pattern
description: This exact defect (injecting a steering system prompt into a "vanilla baseline" model call) has recurred across multiple files; read this before touching any baseline-collection code.
---

The bug: a hardcoded system prompt ("You are a helpful assistant. Give
thoughtful, specific, honest answers.") gets injected into calls meant to
capture a competitor model's *unsteered* default behavior for benchmarking.
This defeats the purpose of a vanilla baseline and has been fixed three times
in different locations: in-app runtime paths (twice), then the standalone
`scripts/benchmarks/competitive/collect-outputs.ts` and `collect-track2.ts`
collectors (most recently).

**Why it keeps recurring:** each fix was scoped only to the specific file(s)
named in that task, and no one swept the rest of the benchmark script family
for the same copy-pasted pattern. The standalone collector scripts were never
in scope for the earlier in-app fixes.

**How to apply:** if you are asked to fix or audit this defect again, grep the
full repo for the literal string (`"You are a helpful assistant"`) AND for the
general pattern of a hardcoded `role: "system"` / `system:` / `systemInstruction`
value inside any file that collects a "baseline" / "vanilla" model response —
not just the file named in the task. Legitimate judge/scorer system prompts
(e.g. `DIRECTION_SYSTEM`, `VERDICT_SYSTEM` in `score-track1.ts`/`score-track2.ts`)
are a different thing and are NOT this bug — don't touch those.

**Non-comparability marking decision:** when old baseline output files were
already collected with the contaminated prompt, the chosen remedy was a
documentation-level notice (a caveat section in the script family's
`README.md` plus an explanatory comment block at the top of each fixed
collector file) rather than a schema-level flag propagated through
`ModelOutput` → `Track1Score` → `report.ts`. The schema-propagation approach
was rejected as disproportionate: it would have required touching
`types.ts`, `score-track1.ts`, and `report.ts` — files outside the task's
named scope — to retrofit a field that ~120 already-collected raw output
files (plus ~280 derived score files) would still lack, so the automated
check would be permanently incomplete for old data anyway. Re-collecting and
re-scoring the affected baselines is the actual fix for stale data; that is
benchmark-collection work and requires explicit user authorization to run.
