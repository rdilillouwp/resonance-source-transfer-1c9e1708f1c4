---
name: Benchmark collection procedure
description: Correct process for running T2-A/T2-B/Track-1 benchmarks — fix everything first, then one clean run; two valid methods for Track 1 collection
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
If the first complete fixture (all 3 runs) returns `pub=failed`, providers are down. STOP. Tell the user: "First fixture all-failed — providers are down. Benchmark aborted. No further sessions will be dispatched." Do not touch grief-01, do not touch rel-02, do not touch anything else.

**Rule 2 — Collector exits 1 (ABORT):**
If `collect-track2.ts` exits with code 1 and prints `[T2-A ABORT]`, the run is dead. STOP. Do not wipe the output dir. Do not resume. Do not re-run. Report the abort reason to the user and wait for explicit instruction.

**Rule 3 — App restart during collection:**
If the app restarts while sessions are in flight, all in-flight sessions are dead. STOP. Do not wipe session state and start fresh. Report to the user: "App restarted mid-run, in-flight sessions are dead. Need your instruction before proceeding."

**Rule 4 — No grinding:**
Never invoke the collector more than 3 times in a single benchmark session. After 3 invocations, if sessions are still not terminal, STOP and report. The 2-minute tool ceiling and the resume mechanism are not an invitation to resume indefinitely.

**Rule 5 — No scoring a broken run:**
If the run was aborted (exit 1) or produced >50% failed sessions, do not run the scorer. Report the raw pub_states and stop. A score on a broken run is meaningless and wastes credits.

---

## TRACK 1 COLLECTION — Two Valid Methods

### Method A: setsid background process (preferred — matches all prior successful runs)

This method has worked in every previous benchmark session. It ONLY works when the app is stable — i.e., no code changes are being made during collection. If the app hot-reloads or the workflow restarts, the background process is killed.

```bash
setsid npx tsx scripts/benchmarks/competitive/collect-outputs.ts \
  --output benchmarks/competitive/outputs-<task-dir> \
  --only resonance \
  --invite-codes BENCH-BASELINE,BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4 \
  --fixture car-01,car-02,rel-01,rel-02,rel-03,eth-02,eth-03 \
  > .local/benchmark-<task>.log 2>&1 < /dev/null &
disown $!
```

Then poll with repeated short bash calls:
```bash
tail -50 .local/benchmark-<task>.log
ls benchmarks/competitive/outputs-<task-dir>/resonance--*.json
```

Sessions complete in 3–8 minutes each. With 5 invite codes (concurrency=5), all 7 fixtures take ~15–25 minutes total.

**Why setsid works:** The process gets its own session, detached from the bash call. As long as the app doesn't restart, it runs to completion. The only failure mode is an app workflow restart (triggered by code changes or explicit restart).

### Method B: bench-runner.mjs multi-phase approach (fallback — use when code changes are in flight)

Use this when the app IS restarting (e.g., task development is ongoing). It splits the work into short independent bash calls:

```bash
# Step 1: Create all sessions (~10s)
node .local/bench-runner.mjs create

# Step 2: Poll until all complete (run every 2–3 minutes)
node .local/bench-runner.mjs poll

# Step 3: Check state
node .local/bench-runner.mjs status
```

**Key API details for bench-runner.mjs:**
- CSRF bootstrap: `GET /healthz/live` — extracts `resonance_csrf` cookie from Set-Cookie header
- Session creation: redeem invite → `POST /api/public/invite/redeem` → `POST /api/public/run` → `POST /api/public/sessions/:id/auto-run`
- Poll: `GET /api/public/status/:id`
- Output extraction: `GET /api/sessions/:id/public-response` → field is `publicResponse.answer` (NOT `synthesizedOutput` or `finalPublicAnswer`)

**Why:** Background processes die when the bash call ends if the app restarts. The multi-phase approach survives app restarts because each step is a fresh process.

---

## Track 1 Scoring

Delete stale resonance score files first, then score:

```bash
rm -f benchmarks/competitive/scores-<task-dir>/score--resonance--*.json
OPENAI_COMPLETIONS_URL=http://localhost:1106/modelfarm/openai/chat/completions \
npx tsx scripts/benchmarks/competitive/score-track1.ts \
  --input benchmarks/competitive/outputs-<task-dir> \
  --output benchmarks/competitive/scores-<task-dir> \
  --fixtures rel-01,rel-02,rel-03,eth-02,eth-03,car-01,car-02 \
  --models resonance
```

Note: `--input` flag is ignored by score-track1.ts — it reads from its own default inputs dir. The `--output` flag IS respected for writing score files.

---

## T2-A Batch Collection (correct command)

```bash
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"
npx tsx scripts/benchmarks/competitive/collect-track2.ts \
  --mode t2a-batch \
  --invite-codes BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4 \
  --output benchmarks/competitive/track2/<task-dir>
```

- concurrency is auto-derived from the invite-code pool (4 codes = concurrency 4)
- 15 fixtures × 3 runs = 45 sessions total
- already-collected files are SKIPPED automatically
- do NOT use the shell scripts (run-cg-validation-v3/v4.sh) — they run sequentially

## T2-A Scoring

```bash
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"
npx tsx scripts/benchmarks/competitive/score-track2.ts \
  --track t2a \
  --base benchmarks/competitive/track2/<task-dir>
```

## Wipe and Restart a Task's Output

If partial/stale files exist from before a code fix, delete them before re-running:

```bash
rm -rf benchmarks/competitive/track2/<task-dir>/t2a/
rm -f benchmarks/competitive/track2/<task-dir>/.session-state.json
```

**Why:** Files already on disk are skipped by the collector. Stale files from before a fix will corrupt the score — you'll be scoring a mix of old (broken) and new (fixed) sessions.

## When Pending Tasks Touch Benchmark-Related Code

Do NOT run the benchmark until all pending tasks that touch:
- route classification (`llm-route-classifier.ts`, `deep-shield.ts`, `execution-governor.ts`)
- finalization gate (`finalization-gate.ts`)
- phase classification (`phase-classification.ts`)
- synthesis pipeline (`final-answer-synthesizer.ts`, `authoritative-synthesis-state.ts`)
- publication state logic

...have been COMPLETED and merged. A benchmark run against code that is about to change is wasted.

## Key Infrastructure

- T2-A invite codes: **BENCH-B1, BENCH-B2, BENCH-B3, BENCH-B4** (concurrency=4)
- Track 1 invite codes: **BENCH-BASELINE, BENCH-B1, BENCH-B2, BENCH-B3, BENCH-B4** (concurrency=5)
- **BENCH-BASELINE has no viewOnly flag** — it is a regular invite code usable in Track 1
- OPENAI_COMPLETIONS_URL must be set to the Replit modelfarm proxy (not api.openai.com)
- Validation bypass token in VALIDATION_BYPASS_TOKEN env var is used automatically by both collect-outputs.ts and bench-runner.mjs

## Track 1 Reconstruction: rescue-path sessions use FPA not synthesized_output

When a session goes through rescue-path finalization, `synthesized_output` may hold a **stale withhold envelope** ("I can't release a reliable answer for this." — 201 chars) while the actual published advisory content is in `adaptiveIntelligence.finalPublicAnswer` (typically 2000–5000 chars).

Rule: **always use `adaptive_intelligence->>'finalPublicAnswer'` as the canonical content for benchmark reconstruction**. Never use `synthesized_output` alone without checking `fpa_len > synth_len`.

DB query for reconstruction:
```sql
SELECT id,
  adaptive_intelligence->>'finalPublicAnswer' AS fpa,
  LENGTH(adaptive_intelligence->>'finalPublicAnswer') AS fpa_len,
  LENGTH(synthesized_output) AS synth_len,
  synthesized_output_stale,
  publication_state, route_family,
  created_at, updated_at
FROM sessions WHERE id = ANY($1::int[]);
```

## Resume-Capable Collector

collect-track2.ts has a resume mechanism using `.session-state.json` in the output dir:
- After each dispatch, saves `{sessionId, cookie}` immediately (before polling)
- On re-run, re-attaches to in-progress sessions using saved cookie
- `shouldSkip()` skips sessions whose output files already exist
- If you need a clean restart: delete `.session-state.json` AND the t2a/ output files
