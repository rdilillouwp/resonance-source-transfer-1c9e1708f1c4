---
name: Track 1 scorer --input flag is ignored
description: score-track1.ts ignores the --input flag and always reads from its default benchmarks/competitive/outputs directory
---

## The Bug

`score-track1.ts --input benchmarks/competitive/outputs-rebench-1920` logs `Inputs: benchmarks/competitive/outputs` — the `--input` flag is silently ignored. The scorer always reads from `benchmarks/competitive/outputs` regardless of what is passed.

**Why:** The scorer has a hardcoded default and the flag parsing doesn't override it. Unknown if this is intentional (since the authoritative baseline outputs live in `benchmarks/competitive/outputs`) or a bug.

## Effect on Benchmark Comparisons

Any post-fix resonance scoring using a NEW output dir (e.g., `outputs-rebench-1920`) will:
- Score new files ONLY if `outputs-rebench-1920/resonance--<fixture>.json` matches a fixture pattern
- BUT for files not in `outputs-rebench-1920`, fall back to `benchmarks/competitive/outputs` 

In practice: if eth-03 was knowledge_gap in the new run (201-char withhold written to `outputs-rebench-1920`), but `outputs/resonance--eth-03.json` has the old good output — the scorer reads and scores the OLD good file, masking the regression.

## How to apply

When running Track 1 scoring on new session outputs:
1. Verify output files exist in `benchmarks/competitive/outputs/` (the default dir), NOT just in `outputs-rebench-1920/`
2. OR: manually copy/symlink new outputs to `benchmarks/competitive/outputs/` before scoring
3. Always cross-check scored fixture against file timestamps to ensure you're not scoring stale pre-fix content
