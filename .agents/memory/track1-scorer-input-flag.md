---
name: Track 1 scorer flags — verified correct
description: score-track1.ts --inputs flag IS respected; old note claiming it was ignored was wrong
---

## Correction

The old version of this note claimed `score-track1.ts` ignores the `--input` flag and always reads from its hardcoded default. **This was wrong.**

## Verified facts (read from source 2026-06-24)

- The flag is `--inputs` (plural), not `--input` (singular)
- Line 44: `const INPUTS_DIR = getArg("--inputs") ?? "benchmarks/competitive/outputs";`
- Line 286: `fs.readdirSync(INPUTS_DIR)` — INPUTS_DIR is used directly
- The `--inputs` flag IS respected. Pass it to read from any directory.

## Correct scoring procedure

Competitor files (gpt-5, claude-sonnet-4-5) live in `benchmarks/competitive/outputs/`. New RESONANCE outputs go to a fresh named dir. Since the scorer needs all three models in one dir, the simplest approach is:

```bash
# Copy new resonance files to the default dir (competitors already there)
cp benchmarks/competitive/outputs-<task-dir>/resonance--*.json benchmarks/competitive/outputs/

# Then score without --inputs flag (reads from default dir that now has all 3 models)
OPENAI_COMPLETIONS_URL=http://localhost:1106/modelfarm/openai/chat/completions \
npx tsx scripts/benchmarks/competitive/score-track1.ts \
  --output benchmarks/competitive/scores-<task-dir> \
  --fixture $FIXTURE \
  --model resonance,gpt-5,claude-sonnet-4-5 \
  --overwrite
```

**Why:**
The `--inputs` flag works, but since competitors are always in the default dir, copying resonance there is cleaner than trying to copy all competitor files to a new dir. Both approaches work.
