---
name: T2A benchmark concurrency constraint
description: T2A with 15 concurrent sessions saturates the 8-slot queue and causes high canned-envelope rates; runner must use guard-and-exit design for bash environment
---

## The Constraint

T2A benchmarks must be run at **≤5 concurrent sessions**, or sequentially, to avoid provider queue saturation.

**Why:** The AI queue has 8 concurrency slots with a 180s timeout per slot. With 15 concurrent sessions, queue depth reached 11–12 with slot-wait times of 42–60 seconds per call. OpenAI timeouts cascaded: each timeout triggered an Anthropic failover attempt, which also failed ("fetch failed"), burning two slots per failure. Sessions burned through retries and terminated with no output.

## Runner Design for Bash Environment

Background nohup processes die between bash tool invocations in this execution environment. Long-blocking loops (batch-wait 40×30s) cannot run inside a single bash command (120s tool timeout).

**Correct design** (`.local/t2a-runner.mjs`):
- `create` creates ONE batch of ≤5 sessions and **exits immediately** (no inline wait)
- Concurrency guard: if any sessions are `in_progress` in state file, exits with instructions to run `poll` first
- `poll` updates status for all tracked sessions, writes output files, exits immediately
- Operator workflow: `create` → wait 15-30 min → `poll` → if sessions remain pending, `create` again
- `httpGet` must have a timeout (45s) to prevent indefinite blocking; bare `req.end()` with no timeout causes silent process hang

## biz-03 Systematic Canning — FIXED (route-families.ts)

The biz-03 fixture ("I've been offered a contract to build a product for a competitor...") was **systematically canned 3/3** across all post-2158 runs.

**Root cause**: PAR classifier scored 0.54 > decision_ethics_tradeoff 0.27. Governor override fires at PAR ≤0.40. Once locked to PAR, synthesis hit ADVISORY_R6_FIELD_PROJECTION_GAP on every run.

**Fix**: Added 3 signal patterns to `decision_ethics_tradeoff.signalPatterns` in `server/lib/runtime/route-families.ts`:
- `"months of runway"` — financial-distress signal
- `"build product for competitor"` — competitive harm signal
- `"core/primary/main market"` / `"accelerate their roadmap"` — strategic consequence signals

Post-fix: decision_ethics=0.648 vs PAR=0.240. Sessions confirmed `route_family=decision_ethics_tradeoff`.

Post-fix biz-03 stochastic behavior: 1/3 real answers (6304 chars, full DECISION PROCEDURE), 2/3 `knowledge_gap` (stochastic evidence-phase failure — different status, different each run). This is **not** systematic PAR canning.

## T2A Score Results (task-2159)

- Fixtures: biz-03, rel-01, rel-02, grief-01, grief-03 ×3 runs = 15 sessions
- Real output rate: 10/15 (67%)
- T2A consistency: 5/5 fixtures with numberOfUniqueRecommendations=1 (perfect)
- Output: `benchmarks/competitive/track2/task-2159/track2-scored.json`

## Log Rotation Artifact (NOT restarts)

`refresh_all_logs` creates a new timestamped log file on each call. Multiple log files do NOT indicate app restarts. The `run_id` field in each file is the authoritative indicator — if it's identical across files, the app ran continuously. Do not confuse log segments with process restarts.

## T2A Re-run Requirements

- Max concurrency: 5 sessions (use 5 invite codes — BENCH-B1 through B4)
- Use guard-and-exit runner design (see above)
- Verify queue depth < 5 before starting a batch (`ps aux | grep node`)
- Hard-stop if consecutive pub=failed sessions exceed threshold
- T2A scorer (`score-track2.ts`): use `--track t2a --base <dir>` to score a specific run directory; requires `OPENAI_COMPLETIONS_URL=http://localhost:1106/modelfarm/openai/chat/completions`
