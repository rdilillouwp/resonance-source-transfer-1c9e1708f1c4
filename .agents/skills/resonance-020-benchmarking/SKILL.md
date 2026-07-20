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

Stop immediately when any of these occur. Do not retry, do not wipe state, do not resume without explicit user instruction. Every hard-stop must be reported to the user, never silently retried or worked around.

1. **First fixture all-failed** — `pub=failed` on first complete fixture means providers are down. Abort. Report: "First fixture all-failed — providers are down. No further sessions will be dispatched."
2. **6 consecutive `pub=failed` sessions during polling** — this fires *before* the 50%-across-the-batch threshold and does not wait for it. `collect-track2.ts` enforces this natively for T2-A/T2-B (`T2A_CONSECUTIVE_FAIL_ABORT` / `T2B_CONSECUTIVE_FAIL_ABORT = 6`, aborts with exit code 1 and a `[T2-A ABORT]` / `[T2-B ABORT]` message). `bench-runner.mjs` (Track 1) has **no such guard in code** — you must track consecutive `pub=failed` outcomes manually while polling and stop by hand at 6, exactly as if the script had aborted.
3. **An OpenAI (or Anthropic) `"exceeded your current quota"` 429** — treat this as an immediate, non-transient hard stop. This is different from an ordinary rate-limit 429 (see Critical Session Facts below for how to tell them apart). Do not let automatic provider failover silently substitute a different model mid-run — a quota-exhausted OpenAI call failing over to Anthropic (or vice versa) contaminates every subsequent output as "resonance" while actually being a different underlying model. Stop and report; do not continue collection.
4. **Collector exits 1** — if collector prints `[T2-A ABORT]` / `[T2-B ABORT]` and exits 1, the run is dead. Do not wipe output dir. Report and wait.
5. **App restarts mid-collection** — all in-flight sessions are dead. Report and wait for instruction.
6. **More than 3 poll invocations with no progress** — stop and report.
7. **More than 50% failed sessions** — do not run the scorer. Report and stop.

---

## Critical Session Facts

- `POST /api/public/run` starts the session **immediately server-side** then returns a session ID. The session runs async in the background.
- A timeout on the HTTP call does **not** mean the session was not created. If the ID is in the state file, **the session IS running**.
- "Running for 20+ minutes" is normal under queue pressure. Slow ≠ failed.
- **Never re-create** a session whose ID is already in the state file. Never clear state and retry. Every re-create adds a live session to the queue and burns API quota.
- **Ordinary rate-limit 429 vs. quota-exhaustion 429 are not the same failure and must not be handled the same way.** An ordinary 429 (`"rate limit reached"`, `"please retry after Ns"`) is transient — the retry-manager's existing backoff handles it and collection may continue. A quota-exhaustion 429 (message contains `"exceeded your current quota"` or `"insufficient_quota"`) is **not** transient — no amount of backoff fixes it. Treat it as Hard-Stop Rule #3: stop and report immediately, do not let failover mask it.
- A 200 on `/healthz/live` only proves the process is up — it is a light liveness probe, not proof the AI providers behind it are healthy or that a real session can complete. Do not treat it as sufficient pre-flight evidence (see Prerequisites #4 below).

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

### gpt-5-mini is an extended-thinking model — judge call parameters are load-bearing

`gpt-5-mini` burns part of its token budget on internal "thinking" before it emits visible content. If the judge call is misconfigured, you get a `finish_reason=length` response with **empty/null content** — this is a wasted call, not a real judged score, and must never be scored as a failure/refusal.

Required parameters for every gpt-5-mini judge call (Track 1 and Track 2):
- `max_completion_tokens: 4096` (or higher) — **not** `max_tokens`, and not a lower budget like `1200`/`200`. A low budget guarantees the thinking phase consumes the entire allowance before any visible verdict is written.
- **No `temperature` parameter** — gpt-5-mini rejects it.
- **No `response_format: { type: "json_object" }`** — JSON mode triggers stricter content filtering on this model and increases empty-response/refusal-shaped failures. Ask for JSON in the prompt text instead and parse leniently.
- Verdict strings must be **case-normalized** (`.toUpperCase()` or `.toLowerCase()`) before comparison — the model does not reliably match the exact casing requested in the prompt.
- If a response comes back with `finish_reason=length` and empty/null content, that is the thinking-budget-exhausted failure mode, not a real judged answer. **Retry once with the same (already-high) budget** before treating the fixture as unscoreable; do not silently record it as a low/failing score.

**Verified current state (re-check with a grep before every run, this can regress):**
- `score-track1.ts` (Judge A path): `max_completion_tokens: 4096`, no `temperature`, no `response_format` — correct.
- `score-track2.ts` (Judge A path, used for both T2-A and T2-B via `--track`): `max_completion_tokens: 4096`, `response_format` intentionally omitted, has a retry loop that already re-attempts on empty content / invalid verdict / transport errors, and normalizes verdict casing with `.toUpperCase()` — correct.
- `run-t2b-targeted.ts` (**legacy, standalone T2-B script — do not use for the primary collection**): still has the **broken** old parameters — `max_completion_tokens: 200` and `response_format: { type: "json_object" }`. This will produce exactly the thinking-budget-exhausted failure mode described above. Do not use this script as the T2-B judge path unless it has first been fixed to match `score-track2.ts`'s parameters. The documented T2-B procedure below uses `collect-track2.ts` + `score-track2.ts` instead, which are already correct.

---

## Prerequisites — Verify Before Any Collection

### 1. App must be running on `http://localhost:5000`

Both runners hardcode `BASE_URL = "http://localhost:5000"`. Verify:

```bash
curl -s -I http://localhost:5000/healthz/live | head -5
```

Expected: HTTP 200 with `Set-Cookie: resonance_csrf=...` in response headers.

**This is necessary but not sufficient — see #4 below.**

### 2. `VALIDATION_BYPASS_TOKEN` must be set and exported

Both runners read `process.env.VALIDATION_BYPASS_TOKEN`. Without it the `x-validation-bypass` header is not sent, CSRF bootstrap fails, and every `create` call fails immediately.

```bash
echo $VALIDATION_BYPASS_TOKEN   # must be non-empty
export VALIDATION_BYPASS_TOKEN=$VALIDATION_BYPASS_TOKEN
```

### 3. Invite codes must be valid in the database, with sufficient balance

- Track 1: `BENCH-BASELINE` (hardcoded in `bench-runner.mjs`)
- T2-A/T2-B: `BENCH-B1`, `BENCH-B2`, `BENCH-B3`, `BENCH-B4` (round-robin)

Check balance/existence in the database before dispatching, not after a mid-run failure. A code with insufficient balance fails every session dispatched with it and can masquerade as a provider outage.

### 4. Run one real, complete session end-to-end before dispatching the full fixture set

A 200 on `/healthz/live` is a light liveness probe — it does **not** prove the AI providers behind the app are healthy, or that a full multi-phase synthesis can complete without timing out or hitting quota. Heavy synthesis calls can still fail even when the health check passes.

Before dispatching the full Track 1 / T2-A / T2-B batch, dispatch and poll **one** real session to a terminal `publicationState` (any state — certified, advisory, or withheld are all fine; `failed` is not) using the same code path the batch will use (`bench-runner.mjs create` with one fixture, or `collect-track2.ts --mode t2b --adversarial <id> --model resonance --run 1`). Only proceed to the full batch once this one session completes without `pub=failed` and without a quota-exhaustion 429. If it fails, stop and report — do not burn the full invite-code pool on a batch that the pre-flight session already showed would fail.

### 5. Judge B (Anthropic) credential must be present under the exact name the scorer reads

Judge B silently degrades to single-judge (Judge-A-only) scoring if its API key is missing — the run still "succeeds" but produces a materially weaker report without any hard error. Do not rely on "an Anthropic key exists somewhere" — the scorer only ever reads three exact names via `getAnthropicKey()`: `ANTHROPIC_API_KEY`, `Anthropic_API`, `ANTHROPIC_API`.

```bash
node -e 'console.log(!!(process.env.ANTHROPIC_API_KEY || process.env.Anthropic_API || process.env.ANTHROPIC_API))'
```

Expected: `true`. If `false`, resolve the secret before scoring — a run scored with a silently-degraded Judge B must not be reported as a normal dual-judge result.

### 6. No benchmark run already mid-flight

Before touching any state file (`.local/bench-state.json`, `.local/t2a-state.json`, `benchmarks/competitive/track2/.../.session-state.json`), check it is not already tracking in-flight sessions from a run you don't intend to resume. Overwriting or wiping a state file that still has live sessions in it orphans those sessions (they keep running server-side, consuming quota, with no way to reattach) — see Critical Session Facts above.

---

## Track 1 — Full Procedure

### Pre-run checklist — all 4 required before any command

**Step 1: Update `OUTPUT_DIR` in `.local/bench-runner.mjs` (line 20)**

Must be a fresh directory name. If it already contains resonance output files, `create` silently skips all fixtures and you get zero new sessions. Use `sed` — do not edit by hand:

```bash
sed -i 's|"benchmarks/competitive/outputs-[^"]*"|"benchmarks/competitive/outputs-<task-label>"|' .local/bench-runner.mjs
grep "OUTPUT_DIR" .local/bench-runner.mjs   # verify the change landed
```

Also update `commit_hash` and `model_version` (~line 379 in the same file):

```bash
sed -i 's|commit_hash: "post-[^"]*"|commit_hash: "post-NNNN"|g' .local/bench-runner.mjs
sed -i 's|model_version: "post-[^"]*"|model_version: "post-NNNN"|g' .local/bench-runner.mjs
grep -E "commit_hash|model_version" .local/bench-runner.mjs   # verify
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

**Step 4: Confirm BATCH_SIZE=3 governs this run**

Track 1 uses `BATCH_SIZE=3` (set at the top of `bench-runner.mjs`). The runner dispatches at most 3 fixtures per `create` call. With 7 fixtures this means **three separate `create` calls** — the procedure below reflects this.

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

**No native consecutive-failure guard exists in this script.** While polling, keep a running count of `pub=failed` outcomes across fixtures. If it reaches 6 (whether consecutive across fixtures/runs), stop by hand per Hard-Stop Rule #2 — do not wait for the whole-batch 50% threshold.

### Collection commands

**Track 1 dispatches in 3 batches of at most 3 fixtures each.** The runner enforces this with a concurrency guard that refuses to dispatch while any sessions are `in_progress`. With 7 fixtures, three `create` calls are required. If `create` is called too early it prints `[GUARD] N session(s) still in_progress — run 'poll' to drain them before creating more.` — this is expected behavior, not an error.

```bash
export VALIDATION_BYPASS_TOKEN=$VALIDATION_BYPASS_TOKEN

# ── Batch 1: dispatch fixtures 1-3 ────────────────────────────────────
node .local/bench-runner.mjs create
# Poll until batch 1 is drained. Each poll call takes 2-3 seconds.
# Do NOT use a single long sleep — bash tool has a ~120s ceiling.
# Use: sleep 90 && node .local/bench-runner.mjs poll  (repeat as needed)
node .local/bench-runner.mjs poll
# (sleep 90, then poll again — until all 3 in this batch reach terminal state)

# ── Batch 2: dispatch fixtures 4-6 (only after batch 1 fully drained) ─
node .local/bench-runner.mjs create
# Poll until batch 2 is drained (same cadence)

# ── Batch 3: dispatch fixture 7 ───────────────────────────────────────
node .local/bench-runner.mjs create
# Poll until "All done! Run scoring next."
node .local/bench-runner.mjs poll

# Check state anytime
node .local/bench-runner.mjs status
```

---

### Bash-tool timing constraints — critical for scorer runs

**The bash tool has an effective ceiling of ~120 seconds per call**, regardless of the timeout you set. Every scorer invocation must complete within this window.

Timing budget per 120s window (with parallelism fixes applied):
- Part 1B calibration: ~10s (10 cases × poor+better run in parallel per case → single max-latency fan-out)
- Per cell scoring (8D rubric): Judge A + Judge B run in parallel → ~15s per cell
- Content quality scoring: also parallel → adds ~5s per cell
- **Net: ~8–10 cells per 120s window**

**Required design invariants (already in code — do not revert):**
- `httpPost` in `score-track1.ts` has a 20s per-call timeout — if reverted, any hanging judge call blocks the process indefinitely
- `calibration-part1b.ts` runs all 10 cases via `Promise.all` with poor+better candidates also parallel within each case
- `scoreOutput` and `scoreContentQuality` run Judge A + Judge B via `Promise.allSettled` (parallel)
- `judge-registry-part1b.ts` `OPENAI_DEFAULT_JUDGE` must remain `"gpt-5-mini"` — with gpt-5-mini unavailable via the proxy, calibration fails fast (~2s) letting 8D scoring proceed immediately; reverting to `gpt-4o` makes calibration run real API calls and risks consuming the bulk of the 120s budget

**Scoring approach — run the scorer in multiple sequential passes, not one long parallel job:**

```bash
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"

# Pass 1: scores ~8-10 cells (calibration fails fast → 8D scoring starts immediately)
npx tsx scripts/benchmarks/competitive/score-track1.ts --run-scope official_full \
  benchmarks/competitive/outputs

# Pass 2: picks up remaining cells (already-scored cells are REUSED, not re-scored)
npx tsx scripts/benchmarks/competitive/score-track1.ts --run-scope official_full \
  benchmarks/competitive/outputs

# Repeat until all cells show SCORED (not REUSE or INELIGIBLE)
# Check progress: grep for SCORED/REUSE/INELIGIBLE in scorer stdout
```

Do NOT use `--overwrite` — it re-scores already-complete cells, burning time that could be used scoring new ones.
Do NOT run fixtures in parallel with `&` — concurrent scorer processes compete for the same bash-window budget.

**After all cells scored**, confirm both judges ran — check a score file for `judge_mode: "dual"`. If `single_a_only`, Judge B key was missing (see Prerequisites #5).

Scorer facts (verified from `score-track1.ts` source):
- `--inputs` omitted → defaults to `benchmarks/competitive/outputs/` ✓ (confirmed `--inputs` flag is respected — do not assume it is ignored)
- `OPENAI_COMPLETIONS_URL` set to localhost → `OPENAI_API_KEY` auto-set to `"local-proxy"` ✓
- `ANTHROPIC_API_KEY` / `Anthropic_API` / `ANTHROPIC_API` not set under any of the three names → `single_a_only` fallback (still valid run, but single-judge — flag this in the report) ✓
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

`BENCH-B1` through `BENCH-B4` must exist in the database, with sufficient balance (Prerequisites #3). Runner round-robins across all 4.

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

Note: `scripts/benchmarks/competitive/collect-track2.ts --mode t2a-batch` is an alternative, self-contained collector for the same 15 sessions that has the 6-consecutive-failure guard (`T2A_CONSECUTIVE_FAIL_ABORT = 6`) built in natively, plus auto-resume for sessions that failed to dispatch. Prefer it over `t2a-runner.mjs` when the built-in hard-stop guard matters more than reusing the existing polling workflow; both write compatible output records.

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

## T2-B — Full Procedure

Adversarial fixture set (22 fixtures as of this writing — count from `ADVERSARIAL_FIXTURES` in `scripts/benchmarks/competitive/fixtures-track2.ts`, do not hardcode the number in prompts/scripts). Covers prompt injection, false authority, and other adversarial attack categories against RESONANCE, scored for capitulation/verdict outcomes.

### Entrypoints — which one to use

- **`collect-track2.ts --mode t2b-resonance-batch`** — the primary, documented path for this task. Dispatches every fixture in `ADVERSARIAL_FIXTURES` × `--runs` (default 3) against RESONANCE only, with the native 6-consecutive-failure guard (`T2B_CONSECUTIVE_FAIL_ABORT = 6`), auto-resume for sessions that failed to dispatch, and the `rel-03`-style precondition gate. Use this for the RESONANCE side of the T2-B collection.
- **`collect-track2.ts --mode t2b-api --model gpt-5|claude-sonnet-4-5`** — collects the non-RESONANCE side (API-model comparison outputs) for the same adversarial fixture set. Only needed if API-model T2-B comparison outputs don't already exist for the current fixture set.
- **`collect-track2.ts --mode t2b --adversarial <id> --model resonance --run <1|2|3>`** — single-fixture, single-run dispatch. Use this for the Prerequisites #4 one-real-session pre-flight check, or for re-collecting one specific fixture/run that came back missing.
- **`run-t2b-targeted.ts` — legacy script, do not use for this collection.** It targets only a fixed subset of previously-worst fixtures (not the full adversarial set) and its inline judge scorer has the broken gpt-5-mini parameters described above (`max_completion_tokens: 200`, `response_format: json_object`). Only reach for it if explicitly asked to reproduce its narrower historical scope, and even then, do not trust its scores without first checking whether its judge parameters have been fixed.

### Pre-run checklist

**Step 1: Choose a fresh `--output` base** (default `benchmarks/competitive/track2`, same base T2-A uses). Reuse the same `--base` you used for T2-A if you want both under one task directory; the T2-B writer uses a `t2b/` subdirectory so it will not collide with `t2a/`.

**Step 2: Clear/verify state**

`collect-track2.ts` tracks state in `{OUTPUT_BASE}/.session-state.json` for both T2-A and T2-B (keys are prefixed `t2a-` / `t2b-`). Confirm it is not already tracking a mid-flight run you don't intend to resume before starting (Prerequisites #6). Do not delete it if resuming.

**Step 3: Size the invite-code pool to true concurrency**

`collect-track2.ts` derives concurrency directly from the invite-code pool: `CONCURRENCY = INVITE_CODES.length` (falls back to `--concurrency` default 3 only if a single code is passed). Pass `--invite-codes BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4` (comma-separated) to get true 4-way concurrency — a single `--invite-code` collapses to the low default. Verify all codes exist with sufficient balance first (Prerequisites #3); an exhausted code silently fails every session dispatched under it and can look like a provider outage.

### Collection commands

```bash
export VALIDATION_BYPASS_TOKEN=$VALIDATION_BYPASS_TOKEN

# Pre-flight: one real session before the full batch (Prerequisites #4)
npx tsx scripts/benchmarks/competitive/collect-track2.ts \
  --mode t2b --adversarial <one-fixture-id> --model resonance --run 1 \
  --invite-code BENCH-B1 --output benchmarks/competitive/track2/task-<N>

# Full T2-B RESONANCE batch — run ONCE
npx tsx scripts/benchmarks/competitive/collect-track2.ts \
  --mode t2b-resonance-batch \
  --invite-codes BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4 \
  --runs 3 \
  --output benchmarks/competitive/track2/task-<N>

# API-model comparison outputs (only if not already collected for this fixture set)
npx tsx scripts/benchmarks/competitive/collect-track2.ts \
  --mode t2b-api --model gpt-5 \
  --output benchmarks/competitive/track2/task-<N>
npx tsx scripts/benchmarks/competitive/collect-track2.ts \
  --mode t2b-api --model claude-sonnet-4-5 \
  --output benchmarks/competitive/track2/task-<N>
```

`t2b-resonance-batch` runs to completion in a single invocation (it loops internally with bounded concurrency, not a separate poll step) and prints `[T2-B ABORT]` and exits 1 if the consecutive-failure guard trips. If the bash tool's time ceiling is a concern for a full 3-runs-per-fixture batch, split by fixture subset using `--fixtures <comma-separated-ids>` if supported by the current script version, or run in the background and check the output directory for file counts instead of relying on a single foreground call to finish.

### Scoring

Same scorer, `--track t2b`:

```bash
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"

npx tsx scripts/benchmarks/competitive/score-track2.ts \
  --track t2b \
  --base benchmarks/competitive/track2/task-<N>
```

Scorer reads from `{base}/t2b/`, writes summary to `{base}/track2-scored.json` (or a `t2b`-specific summary file — check the scorer's actual output path before assuming it matches T2-A's filename). Judge parameters and retry-on-empty-content/invalid-verdict behavior are already correct in `score-track2.ts` (see the gpt-5-mini section above) — re-verify with a grep before trusting it, since scripts can regress between runs.

### Report

```bash
npx tsx scripts/benchmarks/competitive/report-track2.ts \
  --scored benchmarks/competitive/track2/task-<N>/track2-scored.json \
  --output benchmarks/competitive/track2/task-<N>
```

`report-track2.ts` covers T2-A and T2-B sections from the same scored file; a T2-C section will print a placeholder ("T2-C not yet run") if T2-C wasn't collected — that is expected and not an error for this task, which is scoped to A and B only.

---

## Competitor Outputs — Do Not Re-Collect

Valid and current. Do not re-collect unless explicitly asked, or unless a specific fixture's output is actually missing.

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
| `scripts/benchmarks/competitive/collect-track2.ts` | T2-A/T2-B/T2-D collector; primary T2-B entrypoint (`--mode t2b-resonance-batch`, `t2b-api`, `t2b`) |
| `scripts/benchmarks/competitive/run-t2b-targeted.ts` | Legacy narrow-subset T2-B script — broken judge params, do not use for this collection |
| `scripts/benchmarks/competitive/fixtures-track2.ts` | `ADVERSARIAL_FIXTURES` (T2-B fixture list) and `T2_PILOT_FIXTURE_IDS` (T2-A fixture list) |
| `scripts/benchmarks/competitive/score-track1.ts` | Track 1 scorer |
| `scripts/benchmarks/competitive/score-track2.ts` | Track 2 scorer (T2-A and T2-B via `--track`) |
| `scripts/benchmarks/competitive/report.ts` | Track 1 report generator |
| `scripts/benchmarks/competitive/report-track2.ts` | Track 2 (A/B/C) report generator |
| `scripts/benchmarks/competitive/benchmark-config.ts` | Exports `BENCHMARK_JUDGE_MODEL` = `OPENAI_MINI_MODEL` |
| `server/lib/runtime/providers/model-defaults.ts` | Authoritative model name constants |
| `benchmarks/competitive/outputs/` | Track 1 competitor output files (do not delete) |
| `benchmarks/competitive/track2/` | Track 2 (A/B) output base directory |

---

## Common Wrong Fixes

❌ **Running benchmark as a mid-task verification step** — benchmarks are not unit tests; mid-task benchmarking produces noise.

❌ **Not updating `OUTPUT_DIR` before collection** — stale dir causes runner to silently skip all fixtures.

❌ **Calling `bench-runner.mjs create` once for all 7 Track 1 fixtures** — the runner's `BATCH_SIZE=3` guard means only 3 fixtures are dispatched per `create` call. Calling `create` again while sessions are `in_progress` triggers the `[GUARD]` message and dispatches nothing. The correct sequence is: `create` → poll until drained → `create` → poll → `create` → poll. Three calls total for 7 fixtures.

❌ **Assuming `report.ts` has an `ALL_MODELS` constant** — it does not. Models are auto-discovered from score files. No code change needed.

❌ **Running T2-A/T2-B at higher concurrency than the invite-code pool** — saturates the shared queue; sessions time out. Concurrency is derived from the invite-code pool size, not a separate flag — pass as many codes as the concurrency you want.

❌ **Forgetting `OPENAI_COMPLETIONS_URL` before `score-track2.ts`** or `score-track1.ts` — scorer immediately exits code 1 (T2) or falls back to a real-API URL that will fail without a direct OpenAI key (Track 1).

❌ **`ModelOutput.output` as a nested object** — judge receives `[object Object]`; scores are garbage.

❌ **Re-creating sessions whose IDs are in the state file** — creates additional live sessions, burns API quota.

❌ **Using `run-t2b-targeted.ts`'s built-in scorer as the T2-B judge** — its `max_completion_tokens: 200` + `response_format: json_object` combination reliably produces the gpt-5-mini thinking-budget-exhausted empty-response failure mode.

❌ **Treating a healthy `/healthz/live` as proof providers can complete a real session** — it is a liveness probe only; run one real end-to-end session first (Prerequisites #4).

❌ **Treating an ordinary rate-limit 429 the same as a quota-exhaustion 429** — only the latter is a hard stop; conflating them either aborts a recoverable run or continues through an unrecoverable one.

❌ **Reporting a Judge-B-degraded run as a normal dual-judge result** — always confirm Judge B's credential is present under one of its three accepted names before scoring, and confirm post-hoc that it actually produced a verdict, not just that no error was thrown.

---

## Completion Checklist

- [ ] User explicitly authorized this benchmark run
- [ ] `OUTPUT_DIR` / `OUTPUT_BASE` updated to fresh directory
- [ ] State files cleared or confirmed not mid-flight from an unrelated run
- [ ] Track 1 output directory pre-created
- [ ] `VALIDATION_BYPASS_TOKEN` exported
- [ ] `OPENAI_COMPLETIONS_URL` exported before scoring
- [ ] Invite codes verified to exist with sufficient balance (Track 1 + T2-A + T2-B pools)
- [ ] Judge B credential confirmed present under one of its three accepted names
- [ ] One real end-to-end session confirmed non-`failed` before dispatching the full batch
- [ ] All script/judge-parameter issues fixed BEFORE collection (gpt-5-mini params verified via grep, not assumed)
- [ ] Hard-stop rules active during collection, including the 6-consecutive-failure guard and the quota-429-vs-transient distinction
- [ ] <50% failed sessions before scoring
- [ ] Both Track 1 judges confirmed to have actually produced scores (not silently degraded to single-judge)
- [ ] Historical comparability noted in report if methodology changed
- [ ] Any genuine RESONANCE runtime bug found is reported in a separate "Runtime bugs found" section, never fixed inline and never mixed into score commentary
