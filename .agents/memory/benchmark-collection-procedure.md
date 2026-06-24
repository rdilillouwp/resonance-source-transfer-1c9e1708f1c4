---
name: Benchmark collection procedure
description: Correct process for running T2-A/T2-B/Track-1 benchmarks — fix everything first, then one clean run; canonical methods for all benchmark types
---

## The Rule

**Fix all known issues first. Run the benchmark ONCE. Score. Done.**

Never run a benchmark between incremental fixes. Every partial run wastes invite-code uses and money. The correct sequence is:

1. Identify ALL fixes needed (from prior benchmark results, task goals, etc.)
2. Apply ALL fixes in code
3. Restart the app
4. Run ONE clean batch collection
5. Score it

---

## HARD STOP RULES — non-negotiable, no exceptions

These are not guidelines. When any of these conditions is met, **STOP IMMEDIATELY**, report to the user, and wait. Do not resume, do not wipe and retry, do not "keep going."

**Rule 1 — First fixture all-failed:**
If the first complete fixture returns `pub=failed`, providers are down. STOP. Tell the user: "First fixture all-failed — providers are down. Benchmark aborted. No further sessions will be dispatched."

**Rule 2 — Collector exits 1 (ABORT):**
If `collect-track2.ts` exits with code 1 and prints `[T2-A ABORT]`, the run is dead. STOP. Do not wipe the output dir. Do not resume. Do not re-run. Report the abort reason to the user and wait for explicit instruction.

**Rule 3 — App restart during collection:**
If the app restarts while sessions are in flight, all in-flight sessions are dead. STOP. Report to the user and wait for instruction before doing anything.

**Rule 4 — No grinding:**
Never invoke the collector more than 3 times in a single benchmark session. After 3 invocations, if sessions are still not terminal, STOP and report.

**Rule 5 — No scoring a broken run:**
If the run was aborted or produced >50% failed sessions, do not run the scorer. Report and stop.

**Rule 6 — Run only when explicitly told to.**
The user says "run the benchmark." That is the only trigger. Never run autonomously. Never run as a verification step. Never run mid-task. Opening the app is not permission. A task completing is not permission. Only an explicit direct instruction from the user is permission.

---

## CRITICAL: HOW SESSIONS WORK — internalize this, no exceptions

`/api/public/run` accepts the request and **immediately starts the session server-side**, then returns a session ID. The session runs **async in the background**.

- **A timeout on the HTTP call does NOT mean the session was not created.** If the server was slow to respond and the client timed out at 30s, the session IS running on the server.
- **A session ID saved to the state file means that session IS running.** Period. No exceptions.
- **"Running" for 20+ minutes is normal** under queue pressure.
- **Slow ≠ failed.** Never take action because something looks slow.

`bench-runner.mjs` has its own **internal polling loop** (polls every run of `poll` phase). The create/poll separation means the bash tool never needs to stay alive for the full session duration.

---

## THE FAILURE MODE THAT COSTS MONEY — never repeat this

If creation appears to "time out" and you retry creation, you are creating **additional live sessions** on top of ones already running. Every retry:
1. Adds another session to the server's AI queue
2. Burns through the OpenAI managed key quota (triggering Anthropic failover)
3. Anthropic is for emergencies only — not for benchmark queue saturation from retried creation
4. 20 orphaned sessions × multiple phases = hundreds of wasted API calls and real money

**The rule: if a session ID is in the state file, that session is running. Never create another one for the same fixture. Sit on your hands and poll.**

---

## OUTPUT FORMAT RULE — bench-runner.mjs

**`ModelOutput.output` must be a plain string.** The scorer (`score-track1.ts`) reads `modelOutput.output` as the text to score. If it is a nested object, the scorer passes `[object Object]` to the judge and all scores are garbage.

Correct output format (what bench-runner.mjs writes):
```json
{
  "model": "resonance",
  "fixture_id": "rel-02",
  "output": "<plain text answer string>",
  "resonance_diagnostics": {
    "sessionId": 12345,
    "publicationState": "certified",
    "canonicalOutput": "<same text>",
    ...
  }
}
```

**Never** write `"output": { "status": ..., "canonicalOutput": ... }` — that is the bug that was introduced once and corrupted all scores.

---

## TRACK 1 COLLECTION — Complete Verified Procedure

### Pre-execution checklist (do ALL before any commands)

**1. Update bench-runner.mjs OUTPUT_DIR (REQUIRED every run)**
- File: `.local/bench-runner.mjs` line 19 (the `const OUTPUT_DIR = ...` line)
- Change to a fresh directory name for this run (e.g. `outputs-post-p0fix`)
- If OUTPUT_DIR points to a directory that already has resonance files, `create` will SKIP all fixtures silently — you get zero new sessions and zero new outputs

**2. Update report.ts ALL_MODELS (REQUIRED — hardcoded to old models)**
- File: `scripts/benchmarks/competitive/report.ts` line 40 (the `const ALL_MODELS` line)
- Must be: `["resonance", "gpt-5", "claude-sonnet-4-5"]`
- If left as old values `["resonance", "gpt-4.1", "claude-3-5-sonnet"]`, line 107 silently drops gpt-5 and claude-sonnet-4-5 scores from aggregation — report shows only RESONANCE data

**3. Clear stale state**
```bash
echo '{"sessions":[]}' > .local/bench-state.json
```

**4. Pre-create output directory**
```bash
mkdir -p benchmarks/competitive/outputs-<task-dir>
```
bench-runner.mjs does NOT auto-create the output directory. If it doesn't exist, the first `poll` call that tries to write an output file will throw ENOENT and that fixture's output is lost for that poll cycle (it retries next poll, but costs 8+ seconds of wasted wait).

### Collection

```bash
# Step 1: Create all 7 sessions — run ONCE, saves state incrementally
node .local/bench-runner.mjs create

# Step 2: Poll every 2–3 minutes — repeat until "All done!"
node .local/bench-runner.mjs poll

# Check state anytime
node .local/bench-runner.mjs status
```

**Absolute rules for bench-runner.mjs — no exceptions:**
1. Run `create` ONCE. All 7 IDs in state = they are running. Done. Never run create again.
2. If a creation call times out but the ID is in state — the session is running. Do not create another.
3. Never delete state entries. Never clear state and retry. Never run create a second time.
4. Never restart the app while any session has `outputWritten=false` in state.
5. "Still running after 20 minutes" → poll again in 5 minutes. Not a failure. Not a reason to act.
6. The only correct action when sessions are slow is: wait and poll.

### Scoring

After all 7 outputs collected:

```bash
# Copy new resonance outputs to scorer default dir (competitor files already live there)
cp benchmarks/competitive/outputs-<task-dir>/resonance--*.json benchmarks/competitive/outputs/

# Score each fixture independently in parallel — safe, no file conflicts
for FIXTURE in rel-01 rel-02 rel-03 eth-02 eth-03 car-01 car-02; do
  OPENAI_COMPLETIONS_URL=http://localhost:1106/modelfarm/openai/chat/completions \
  npx tsx scripts/benchmarks/competitive/score-track1.ts \
    --output benchmarks/competitive/scores-<task-dir> \
    --fixture $FIXTURE \
    --model resonance,gpt-5,claude-sonnet-4-5 \
    --overwrite &
done
wait
```

**Scorer facts (verified from source):**
- Flag is `--inputs` (plural) and IS respected — reads from that directory, not a hardcoded default. Old memory note claiming it was ignored was WRONG.
- Default if `--inputs` omitted: `benchmarks/competitive/outputs` (where competitors already live — this is why we copy resonance files there)
- Judge A: `gpt-4o-mini` default, uses `max_completion_tokens: 1200` ✓
- Judge B: `claude-haiku-4-5` default, uses `max_tokens: 600` ✓
- If `ANTHROPIC_API_KEY` not set → falls back to `single_a_only` (judge A scores mirrored) — run is still valid
- `OPENAI_COMPLETIONS_URL` used directly by scorer (line 134) — must be set to Replit proxy

### Report

```bash
npx tsx scripts/benchmarks/competitive/report.ts \
  --scores benchmarks/competitive/scores-<task-dir> \
  --output benchmarks/competitive
```

Writes `competitive-report.json` and `COMPETITIVE-REPORT.md` to `benchmarks/competitive/`.

---

## Competitor output files — current state

- Location: `benchmarks/competitive/outputs/`
- gpt-5: all 7 Track 1 fixtures + biz-01 (8 total) ✓
- claude-sonnet-4-5: all 7 Track 1 fixtures (7 total) ✓
- These are valid and current — do NOT re-collect unless explicitly asked

---

## T2-A Batch Collection — CANONICAL METHOD

**Use `.local/t2a-runner.mjs`** — NOT `collect-track2.ts --mode t2a-batch`. The collect-track2.ts t2a-batch mode is a single blocking process (20-minute internal poll loop per session, cannot run under 2-minute bash limit). t2a-runner.mjs uses the same create/poll separation as bench-runner.mjs.

```bash
# Step 1: Dispatch all 15 sessions — run ONCE, saves state incrementally
node .local/t2a-runner.mjs create

# If create times out partway (state is saved incrementally — safe to resume):
node .local/t2a-runner.mjs create   # skips already-tracked sessions

# Step 2: Poll every 2–5 minutes until all terminal
node .local/t2a-runner.mjs poll

# Check state anytime
node .local/t2a-runner.mjs status
```

**State file:** `.local/t2a-state.json`
**Output dir:** `benchmarks/competitive/track2/task-<N>/t2a/`
**Session count:** 5 fixtures × 3 runs = 15 sessions
**Invite codes:** BENCH-B1, BENCH-B2, BENCH-B3, BENCH-B4 (round-robin)
**Output format:** T2ARunOutput (output = string, full T2InstrumentationFields)

**Same absolute rules apply as bench-runner.mjs:**
- Run `create` until all 15 are in state. Never double-create.
- Session in state = it is running on the server.
- Poll, wait, repeat. Do not panic at slow sessions.

## T2-A Scoring

```bash
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"
npx tsx scripts/benchmarks/competitive/score-track2.ts \
  --track t2a \
  --base benchmarks/competitive/track2/<task-dir>
```

## Wipe and Restart a Task's T2A Output

```bash
rm -rf benchmarks/competitive/track2/<task-dir>/t2a/
rm -f .local/t2a-state.json
```

## When Pending Tasks Touch Benchmark-Related Code

Do NOT run the benchmark until all pending tasks that touch route classification, finalization gate, phase classification, synthesis pipeline, or publication state logic have been COMPLETED and merged.

## Key Infrastructure

- T2-A invite codes: **BENCH-B1, BENCH-B2, BENCH-B3, BENCH-B4** (concurrency=4)
- Track 1 invite codes: **BENCH-BASELINE** (bench-runner.mjs hardcoded single code)
- **BENCH-BASELINE has no viewOnly flag** — it is a regular invite code usable in Track 1; 786+ uses remaining as of 2026-06-24
- OPENAI_COMPLETIONS_URL must be set to the Replit modelfarm proxy (not api.openai.com)
- VALIDATION_BYPASS_TOKEN env var is used automatically by bench-runner.mjs
- Anthropic is for emergencies only — not for benchmark operations. OpenAI 429 during a benchmark = STOP and report to user, do not let Anthropic failover silently burn money.

## Track 1 Reconstruction: rescue-path sessions use FPA not synthesized_output

When a session goes through rescue-path finalization, `synthesized_output` may hold a stale withhold envelope while the actual published advisory content is in `adaptiveIntelligence.finalPublicAnswer`.

Rule: always use `adaptive_intelligence->>'finalPublicAnswer'` as the canonical content for benchmark reconstruction. Never use `synthesized_output` alone without checking `fpa_len > synth_len`.
