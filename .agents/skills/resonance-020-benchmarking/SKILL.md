---
name: resonance-020-benchmarking
description: Load when running, modifying, or interpreting RESONANCE benchmark collection, scoring, or reporting.
---

# RESONANCE Benchmarking — Full Verified Procedure

## When To Invoke
- Before running any benchmark collection
- When modifying benchmark runner scripts or scorer configuration
- When interpreting benchmark results

## When Not To Invoke
- For runtime code changes (benchmark scripts are separate from runtime)
- When benchmarks have not been explicitly authorized by the user

---

## Governing Rule

**Fix all known issues first. Run the benchmark ONCE. Score. Done.**

Never run between incremental fixes. Never run as a verification step. Never run autonomously. Only an explicit direct instruction from the user is permission to run.

---

## Hard-Stop Rules — Non-Negotiable

Stop immediately when any of these occur. Do not retry, do not wipe state, do not resume without explicit user instruction.

1. **First fixture all-failed** — `pub=failed` on first complete fixture means providers are down. Abort. Report: "First fixture all-failed — providers are down. No further sessions will be dispatched."
2. **Collector exits 1** — if collector prints `[T2-A ABORT]` and exits 1, the run is dead. Do not wipe output dir. Report and wait.
3. **App restarts mid-collection** — all in-flight sessions are dead. Report and wait for instruction.
4. **More than 3 poll invocations with no progress** — stop and report.
5. **More than 50% failed sessions** — do not run the scorer. Report and stop.

---

## Critical Session Facts

- `POST /api/public/run` starts the session **immediately server-side** then returns a session ID. The session runs async in the background.
- A timeout on the HTTP call does **not** mean the session was not created. If the ID is in the state file, **the session IS running**.
- "Running for 20+ minutes" is normal under queue pressure. Slow ≠ failed.
- **Never re-create** a session whose ID is already in the state file. Never clear state and retry. Every re-create adds a live session to the queue and burns API quota.
- OpenAI 429 during a benchmark = stop and report. Do not let Anthropic failover silently burn money.

---

## Authoritative Model Strings (verified from source)

From `server/lib/runtime/providers/model-defaults.ts`:

| Constant | Value | Role |
|----------|-------|------|
| `OPENAI_DEFAULT_MODEL` | `gpt-5` | Main OpenAI model; collected as Track 1 competitor |
| `OPENAI_MINI_MODEL` | `gpt-5-mini` | Fast/cheap model; **exported as `BENCHMARK_JUDGE_MODEL`** |
| `ANTHROPIC_DEFAULT_MODEL` | `claude-sonnet-4-5` | Main Anthropic model; collected as Track 1 competitor |
| `GEMINI_DEFAULT_MODEL` | `gemini-2.5-flash` | Gemini model |

From `benchmark-config.ts` + scorer files:

| Role | String | Source |
|------|--------|--------|
| **Judge A** (Track 1, T2-A, T2-B) | `gpt-5-mini` | `BENCHMARK_JUDGE_MODEL` → `OPENAI_MINI_MODEL` |
| **Judge B** (Track 1) | `claude-haiku-4-5` | Hardcoded in `score-track1.ts` line 50 |
| Judge B fallback (no Anthropic key) | mirrors Judge A | `score-track1.ts` lines 230–233 |

Track 1 scoring `--model` filter:
```
resonance,gpt-5,claude-sonnet-4-5
```

---

## Prerequisites — Verify Before Any Collection

### 1. App must be running on `http://localhost:5000`

Both runners hardcode `BASE_URL = "http://localhost:5000"`. Verify:

```bash
curl -s -I http://localhost:5000/healthz/live | head -5
```

Expected: HTTP 200 with `Set-Cookie: resonance_csrf=...` in response headers.

### 2. `VALIDATION_BYPASS_TOKEN` must be set and exported

Both runners read `process.env.VALIDATION_BYPASS_TOKEN`. Without it the `x-validation-bypass` header is not sent, CSRF bootstrap fails, and every `create` call fails immediately.

```bash
echo $VALIDATION_BYPASS_TOKEN   # must be non-empty
export VALIDATION_BYPASS_TOKEN=$VALIDATION_BYPASS_TOKEN
```

### 3. Invite codes must be valid in the database

- Track 1: `BENCH-BASELINE` (hardcoded in `bench-runner.mjs`)
- T2-A/T2-B: `BENCH-B1`, `BENCH-B2`, `BENCH-B3`, `BENCH-B4` (round-robin)

---

## Track 1 — Full Procedure

### Pre-run checklist — all 3 required before any command

**Step 1: Update `OUTPUT_DIR` in `.local/bench-runner.mjs` (line 16)**

Must be a fresh directory name. If it already contains resonance output files, `create` silently skips all fixtures and you get zero new sessions.

```js
const OUTPUT_DIR = "benchmarks/competitive/outputs-<task-label>";
```

**Step 2: Clear stale state**

```bash
echo '{"sessions":[]}' > .local/bench-state.json
```

**Step 3: Pre-create the output directory**

`bench-runner.mjs` does NOT auto-create `OUTPUT_DIR`. First write attempt throws ENOENT and that output is lost for that poll cycle.

```bash
mkdir -p benchmarks/competitive/outputs-<task-label>
```

---

### What the runner does — per fixture on `create`

Verified from `bench-runner.mjs` source (lines 94–186):

```
1. GET  http://localhost:5000/healthz/live
        headers: { x-validation-bypass: <VALIDATION_BYPASS_TOKEN> }
        → reads Set-Cookie, extracts resonance_csrf token

2. POST http://localhost:5000/api/public/invite/redeem
        headers: { Cookie: resonance_csrf=<token>, x-csrf-token: <token>, x-validation-bypass: <token> }
        body:    { code: "BENCH-BASELINE", termsAccepted: true }
        → gets resonance_session token

3. POST http://localhost:5000/api/public/run
        headers: { Cookie: resonance_csrf=<token>; resonance_session=<token>, x-csrf-token: <token>, x-validation-bypass: <token> }
        body:    { input: "<fixture prompt>", executionMode: "analyze" }
        → gets sessionId

4. POST http://localhost:5000/api/public/sessions/<sessionId>/auto-run
        (fire-and-forget — failure silently swallowed)
        → triggers session execution pipeline
```

### What the runner does — per pending session on `poll`

Verified from `bench-runner.mjs` source (lines 196–302):

```
1. GET  http://localhost:5000/api/public/status/<sessionId>
        headers: { Cookie: <saved session cookie>, x-validation-bypass: <token> }
        → reads .status or .sessionStatus field

2. If terminal: wait 8 seconds
        Finalization writes publication_state asynchronously. Polling immediately
        can capture null even though the DB value is already set.

3. GET  http://localhost:5000/api/sessions/<sessionId>/public-response
        headers: { Cookie: <saved session cookie>, x-validation-bypass: <token> }
        → canonical output extracted via priority chain:
            publicResponse.answer  →  synthesizedOutput  →  finalPublicAnswer
```

### Collection commands

```bash
export VALIDATION_BYPASS_TOKEN=$VALIDATION_BYPASS_TOKEN

# Step 1: create all 7 sessions — run ONCE
node .local/bench-runner.mjs create

# Step 2: poll — repeat until "All done!"
# bash tool has ~2 minute ceiling; sessions take 8-20+ minutes
# Run poll, let it return, wait 2-3 minutes, run again
node .local/bench-runner.mjs poll
# (wait 2-3 minutes)
node .local/bench-runner.mjs poll
# ... until output says "All done! Run scoring next."

# Check state anytime
node .local/bench-runner.mjs status
```

---

### Scoring

The scorer auto-creates its output directory. No `mkdir` needed.

```bash
# Copy new resonance outputs to scorer's default input directory
# (competitor files gpt-5 and claude-sonnet-4-5 already live there)
cp benchmarks/competitive/outputs-<task-label>/resonance--*.json \
   benchmarks/competitive/outputs/

# Set the OpenAI proxy — required by both scorers
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"

# Score all 7 fixtures in parallel
for FIXTURE in rel-01 rel-02 rel-03 eth-02 eth-03 car-01 car-02; do
  npx tsx scripts/benchmarks/competitive/score-track1.ts \
    --output benchmarks/competitive/scores-<task-label> \
    --fixture $FIXTURE \
    --model resonance,gpt-5,claude-sonnet-4-5 \
    --overwrite &
done
wait
# Judge A = gpt-5-mini (default via BENCHMARK_JUDGE_MODEL)
# Judge B = claude-haiku-4-5 (hardcoded default)
# No --judge-a or --judge-b override needed
```

Scorer facts (verified from `score-track1.ts` source):
- `--inputs` omitted → defaults to `benchmarks/competitive/outputs/` ✓
- `OPENAI_COMPLETIONS_URL` set to localhost → `OPENAI_API_KEY` auto-set to `"local-proxy"` ✓
- `ANTHROPIC_API_KEY` not set → `single_a_only` fallback (still valid run) ✓
- Scorer auto-creates `--output` directory ✓
- Score files written as `score--{model}--{fixtureId}.json` ✓

---

### Report

```bash
npx tsx scripts/benchmarks/competitive/report.ts \
  --scores benchmarks/competitive/scores-<task-label> \
  --output benchmarks/competitive
```

Report facts (verified from `report.ts` source):
- **Models are auto-discovered from score files** — `deriveModelsFromScores()` reads model IDs from disk. No hardcoded model list. No code change needed before running.
- `resonance` is placed first, competitors alphabetically ✓
- Writes `competitive-report.json` and `COMPETITIVE-REPORT.md` to `benchmarks/competitive/` ✓

---

## T2-A — Full Procedure

5 fixtures × 3 runs = 15 sessions. Use `t2a-runner.mjs`.

Fixtures: `biz-03`, `rel-01`, `rel-02`, `grief-01`, `grief-03`

### Pre-run checklist

**Step 1: Update `OUTPUT_BASE` in `.local/t2a-runner.mjs` (line 25)**

```js
const OUTPUT_BASE = "benchmarks/competitive/track2/task-<N>/t2a";
```

`t2a-runner.mjs` auto-creates this directory during `create`. No manual `mkdir` needed.

**Step 2: Clear stale state**

```bash
echo '{"sessions":[]}' > .local/t2a-state.json
```

**Step 3: Verify invite codes**

`BENCH-B1` through `BENCH-B4` must exist in the database. Runner round-robins across all 4.

---

### Collection commands

```bash
export VALIDATION_BYPASS_TOKEN=$VALIDATION_BYPASS_TOKEN

# Step 1: dispatch all 15 sessions — run ONCE
node .local/t2a-runner.mjs create

# Step 2: poll — repeat until "All sessions accounted for!"
# T2-A sessions are heavier — wait 3-5 minutes between polls
node .local/t2a-runner.mjs poll
# (wait 3-5 minutes)
node .local/t2a-runner.mjs poll
# ... until 15/15 outputs collected

# Check state anytime
node .local/t2a-runner.mjs status
```

---

### Scoring

**`score-track2.ts` exits immediately (code 1) if `OPENAI_COMPLETIONS_URL` is not set.**
Verified from `score-track2.ts` lines 82–89 — this is a hard exit, not a graceful fallback.

```bash
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"

npx tsx scripts/benchmarks/competitive/score-track2.ts \
  --track t2a \
  --base benchmarks/competitive/track2/task-<N>
```

Scorer reads from `{base}/t2a/`, writes summary to `{base}/track2-scored.json`.

---

### Wipe and restart a T2-A run

```bash
rm -rf benchmarks/competitive/track2/task-<N>/t2a/
rm -f .local/t2a-state.json
```

---

## Competitor Outputs — Do Not Re-Collect

Valid and current. Do not re-collect unless explicitly asked.

- `benchmarks/competitive/outputs/gpt-5--*.json` — all 7 Track 1 fixtures ✓
- `benchmarks/competitive/outputs/claude-sonnet-4-5--*.json` — all 7 Track 1 fixtures ✓

---

## Relevant Files

| File | Purpose |
|------|---------|
| `.local/bench-runner.mjs` | Track 1 collection runner (create/poll/status) |
| `.local/t2a-runner.mjs` | T2-A batch runner (create/poll/status) |
| `.local/bench-state.json` | Track 1 session state |
| `.local/t2a-state.json` | T2-A session state |
| `scripts/benchmarks/competitive/score-track1.ts` | Track 1 scorer |
| `scripts/benchmarks/competitive/score-track2.ts` | Track 2 scorer |
| `scripts/benchmarks/competitive/report.ts` | Report generator |
| `scripts/benchmarks/competitive/benchmark-config.ts` | Exports `BENCHMARK_JUDGE_MODEL` = `OPENAI_MINI_MODEL` |
| `server/lib/runtime/providers/model-defaults.ts` | Authoritative model name constants |
| `benchmarks/competitive/outputs/` | Competitor output files (do not delete) |

---

## Common Wrong Fixes

❌ **Running benchmark as a mid-task verification step** — benchmarks are not unit tests; mid-task benchmarking produces noise.

❌ **Not updating `OUTPUT_DIR` before collection** — stale dir causes runner to silently skip all fixtures.

❌ **Assuming `report.ts` has an `ALL_MODELS` constant** — it does not. Models are auto-discovered from score files. No code change needed.

❌ **Running T2-A at 15 concurrent sessions** — saturates the 8-slot queue; all sessions time out. Runner uses 4 invite codes (≤4 true concurrency).

❌ **Forgetting `OPENAI_COMPLETIONS_URL` before `score-track2.ts`** — scorer immediately exits code 1.

❌ **`ModelOutput.output` as a nested object** — judge receives `[object Object]`; scores are garbage.

❌ **Re-creating sessions whose IDs are in the state file** — creates additional live sessions, burns API quota.

---

## Completion Checklist

- [ ] User explicitly authorized this benchmark run
- [ ] `OUTPUT_DIR` / `OUTPUT_BASE` updated to fresh directory
- [ ] State files cleared
- [ ] Track 1 output directory pre-created
- [ ] `VALIDATION_BYPASS_TOKEN` exported
- [ ] `OPENAI_COMPLETIONS_URL` exported before scoring
- [ ] All issues fixed BEFORE collection
- [ ] Hard-stop rules active during collection
- [ ] <50% failed sessions before scoring
- [ ] Historical comparability noted in report if methodology changed
