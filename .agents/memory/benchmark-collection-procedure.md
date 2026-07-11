---
name: Benchmark collection procedure
description: Full verified procedure for running Track 1 and T2-A benchmarks — derived from actual successful run artifacts, not theory
---

## Canonical Source

**The full command reference is in `.agents/skills/resonance-020-benchmarking/SKILL.md`.**

This file captures what the **actual run history** proves, including corrections to prior wrong advice.

---

## Verified From Run History (do not contradict these)

### T2A: dispatch all 15 at once — no batching

task-2057-post collected **15/15 output files** with all 15 sessions dispatched in a single
`t2a-runner.mjs create` call. The queue timeout (180s) is **per AI call**, not per session.
Sessions take turns at the slot level across many short sequential calls — they do not hold
a single slot for their entire 8-20 min runtime. Batching was never used in any successful run.

**Do NOT batch T2A into groups.** Dispatch all 15 and poll.

### Track 1 and T2A are always sequential — never concurrent

Every complete run in the directory history has Track 1 and T2A in separate labeled directories
at distinct times. Running both simultaneously means 22 sessions competing for 8 slots — this
has never been done and is not the correct approach. Track 1 must reach "All done!" before
T2A `create` is called.

### Scoring T1 can overlap T2A collection

Track 1 scoring calls the judge APIs (OpenAI/Anthropic), not the runtime queue. It is safe to
start `score-track1.ts` while T2A sessions are running on the server.

### T2A scorer produces 5 scored entries, not 15

`score-track2.ts --track t2a` reads 15 output files (5 fixtures × 3 runs) and aggregates by
fixture into 5 scored entries in `track2-scored.json`. This is expected — not an error.

### The 45-file T2A runs are legacy

Tasks 2003, 2031, 2032 have 45 T2A files because they ran against all 15 fixtures × 3 runs
(the old fixture set). The current `t2a-runner.mjs` runs only 5 fixtures × 3 runs = 15 files.
Do not be confused by the legacy directories.

### Phase D and E do not change the collection procedure

Validation Platform Phase D (Task #2133) and Phase E (Task #2134) added server-side admin
endpoints under `/api/admin/validation/...` and new `server/lib/benchmark/` modules. They do
not add new collection runners and do not change `bench-runner.mjs`, `t2a-runner.mjs`,
`score-track1.ts`, `score-track2.ts`, or `report.ts`.

### score-track1.ts `--since` flag is optional

Task #2107/2108 added `--since <ISO>` to re-score stale files. With a **fresh output directory**
(`scores-post-XXXX` that doesn't yet exist), no existing files are present to skip, so `--since`
is not needed. `--overwrite` still works as before and bypasses all stale checks.

### pub_state=None in T2A outputs is a quality signal, not a process failure

task-2104 T2A: all 15 files have `publicationState=None` — this reflects the pre-fix regression
(PAR synthesis failing), not a timing artifact. The 8s polling delay in the runner is already
present and correct. `None` pub state means the session did not produce a certified or advisory
output. The scorer skips these.

---

## Complete Verified Procedure

### Label convention
Use `post-NNNN` where NNNN is the last merged task number before this benchmark run.
Example: `outputs-post-2147`, `scores-post-2147`, `track2/task-2147/t2a`.

### Pre-run checklist (ALL required before any command)

```
# 1. Update OUTPUT_DIR in .local/bench-runner.mjs (line 20) — exact sed command:
sed -i 's|"benchmarks/competitive/outputs-[^"]*"|"benchmarks/competitive/outputs-post-NNNN"|' .local/bench-runner.mjs
grep "OUTPUT_DIR" .local/bench-runner.mjs   # verify

# 2. Update commit_hash and model_version in bench-runner.mjs (around line 379):
sed -i 's|commit_hash: "post-[^"]*"|commit_hash: "post-NNNN"|g' .local/bench-runner.mjs
sed -i 's|model_version: "post-[^"]*"|model_version: "post-NNNN"|g' .local/bench-runner.mjs
grep -E "commit_hash|model_version" .local/bench-runner.mjs   # verify

# 3. Update OUTPUT_BASE in .local/t2a-runner.mjs (line 25):
sed -i 's|"benchmarks/competitive/track2/task-[^"]*"|"benchmarks/competitive/track2/task-NNNN/t2a"|' .local/t2a-runner.mjs
grep "OUTPUT_BASE" .local/t2a-runner.mjs   # verify

# 4. Clear stale state files
echo '{"sessions":[]}' > .local/bench-state.json
echo '{"sessions":[]}' > .local/t2a-state.json

# 5. Pre-create Track 1 output dir (bench-runner does NOT auto-create; t2a-runner DOES)
mkdir -p benchmarks/competitive/outputs-post-NNNN

# 6. Export VALIDATION_BYPASS_TOKEN
export VALIDATION_BYPASS_TOKEN=$VALIDATION_BYPASS_TOKEN
```

### Step 1 — Track 1 collection (run to completion before starting T2A)

**Track 1 uses BATCH_SIZE=3** (hardcoded in bench-runner.mjs). The runner dispatches at most 3 fixtures per `create` call and refuses to dispatch more while any sessions are `in_progress`. With 7 fixtures, three `create` calls are required: batch 1 (3) → poll until drained → batch 2 (3) → poll until drained → batch 3 (1) → poll until "All done!".

Contrast with T2A, which dispatches all 15 sessions in a single `create` call.

```
# Batch 1: dispatch fixtures 1-3
node .local/bench-runner.mjs create
# Poll until all 3 are done — repeat as needed (each call takes 2-3 seconds):
#   sleep 90 && node .local/bench-runner.mjs poll
# Do NOT use a single long sleep; bash tool has a ~120s ceiling

# If create is called while sessions are still in_progress the runner prints:
#   [GUARD] N session(s) still in_progress — run 'poll' to drain them before creating more.
# This is expected behavior — poll until drained, then run create again.

# Batch 2: dispatch fixtures 4-6 (after batch 1 is fully drained)
node .local/bench-runner.mjs create

# Poll until all 6 are done (same cadence)

# Batch 3: dispatch fixture 7
node .local/bench-runner.mjs create

# Poll until "All done! Run scoring next."
node .local/bench-runner.mjs poll
node .local/bench-runner.mjs status   # check anytime
```

7 fixtures: rel-01, rel-02, rel-03, eth-02, eth-03, car-01, car-02
Invite code: BENCH-BASELINE
Sessions: 8-20+ min each; runner handles 8s finalization delay automatically

### Step 2 — Track 1 scoring (can start while T2A runs)

```
cp benchmarks/competitive/outputs-post-NNNN/resonance--*.json benchmarks/competitive/outputs/
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"

for FIXTURE in rel-01 rel-02 rel-03 eth-02 eth-03 car-01 car-02; do
  npx tsx scripts/benchmarks/competitive/score-track1.ts \
    --output benchmarks/competitive/scores-post-NNNN \
    --fixture $FIXTURE \
    --model resonance,gpt-5,claude-sonnet-4-5 \
    --overwrite &
done
wait
```

Competitor files already in `benchmarks/competitive/outputs/` — do NOT re-collect.
Judge A: gpt-5-mini (via BENCHMARK_JUDGE_MODEL). Judge B: claude-haiku-4-5 (hardcoded).
Produces 21 score files (3 models × 7 fixtures).

**Judge B key aliasing** — the scorer tries these three env var names in order:
`ANTHROPIC_API_KEY` → `Anthropic_API` → `ANTHROPIC_API`. No special setup is needed
as long as the key is present under any of those names. Pre-flight check:
```
node -e 'console.log(!!(process.env.ANTHROPIC_API_KEY || process.env.Anthropic_API || process.env.ANTHROPIC_API))'
```
If none is set, the scorer silently falls back to Judge A only and logs `[JUDGE-B] unavailable`.
This is non-fatal — collection still succeeds — but the result is a single-judge run, not a
dual-judge run. A single-judge result must be reported as degraded, never presented as a normal
dual-judge result. After scoring, confirm Judge B actually fired by inspecting a score file for
the Judge B verdict field.

### Step 3 — T2A collection (after Track 1 is fully out of the queue)

```
node .local/t2a-runner.mjs create
# then poll — repeat every 3-5 min until 15/15 accounted for
node .local/t2a-runner.mjs poll
node .local/t2a-runner.mjs status
```

5 fixtures × 3 runs = 15 sessions: biz-03, rel-01, rel-02, grief-01, grief-03
Invite codes: BENCH-B1 through BENCH-B4 (round-robin)
Dispatch all 15 at once — this is the proven pattern (task-2057-post: 15/15 success)
Sessions: heavier than T1; 3-5 min poll gaps

### Step 4 — T2A scoring

```
npx tsx scripts/benchmarks/competitive/score-track2.ts \
  --track t2a \
  --base benchmarks/competitive/track2/task-NNNN
```

Reads from `{base}/t2a/`, writes `{base}/track2-scored.json`.
Produces 5 scored entries (one per fixture, 3-run consistency aggregated).
OPENAI_COMPLETIONS_URL must be set — scorer exits code 1 immediately if missing.

### Step 5 — Track 1 report

```
npx tsx scripts/benchmarks/competitive/report.ts \
  --scores benchmarks/competitive/scores-post-NNNN \
  --output benchmarks/competitive
```

Models auto-discovered from score files. Writes COMPETITIVE-REPORT.md and competitive-report.json.

---

## Hard-Stop Rules (non-negotiable during collection)

1. First fixture all-failed (pub=failed) → providers are down → abort, report, stop
2. Collector exits 1 with [T2-A ABORT] → do not wipe state → report and wait
3. App restarts mid-collection → all in-flight sessions are dead → report and wait
4. More than 3 poll invocations with no progress → stop and report
5. More than 50% failed sessions → do not score → report and stop
6. OpenAI 429 → stop immediately, report; do not let Anthropic failover silently run

---

## Key Technical Facts

- Both runners: `BASE_URL = "http://localhost:5000"` (hardcoded)
- bench-runner: does NOT auto-create OUTPUT_DIR — must `mkdir -p` manually
- t2a-runner: DOES auto-create OUTPUT_BASE during `create` phase
- bench-runner inter-create delay: 800ms between each session
- t2a-runner inter-create delay: 800ms between each session
- Finalization delay in poll: 8s wait after terminal status before reading public-response
- Queue: 8 slots, 180s timeout per AI call (not per session)
- QUEUE_TIMEOUT_MS default: 180000ms (env: THROTTLE_QUEUE_TIMEOUT_MS)
- Judge A: gpt-5-mini (BENCHMARK_JUDGE_MODEL from benchmark-config.ts → OPENAI_MINI_MODEL)
- Judge B: claude-haiku-4-5 (hardcoded in score-track1.ts line 51)
- Track 1 invite code: BENCH-BASELINE
- T2A invite codes: BENCH-B1, BENCH-B2, BENCH-B3, BENCH-B4
- score-track2.ts exits code 1 immediately if OPENAI_COMPLETIONS_URL not set
- report.ts: no ALL_MODELS constant — models auto-discovered from score files
- evaluator_context injected automatically by scorer from fixtures.ts — no command change needed
- Competitor outputs (gpt-5 and claude-sonnet-4-5) in benchmarks/competitive/outputs/ — do not re-collect

---

## What Has Changed Since Prior Procedure Versions

- score-track1.ts gained `--since <ISO>` flag (task-2107/2108) — optional, not needed with fresh dir
- score-track1.ts now injects evaluator_context into judge prompts (task-2335 H-5) — automatic
- score-track2.ts now injects evaluator_context for T2-A direction classification — automatic
- report.ts: dynamic models (deriveModelsFromScores) + percentage display + dynamic domains — automatic
- Validation Platform Phase A-E: server-side only, zero procedure impact
- "Track 1" renamed to "Layer 5" and "T2-A/B" to "Layer 2/3" in comments only — cosmetic
