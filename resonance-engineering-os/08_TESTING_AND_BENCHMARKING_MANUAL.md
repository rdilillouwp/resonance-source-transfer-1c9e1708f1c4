# RESONANCE Testing and Benchmarking Manual

Testing standards, benchmark collection procedures, golden cases, and scorer configuration.

---

## Test Suite Structure

| Config File | Scope |
|-------------|-------|
| `vitest.unit.config.ts` | Unit tests — fast, isolated |
| `vitest.integration.config.ts` | Integration tests — DB, real dependencies |
| `vitest.golden-cases.config.ts` | Golden case tests — public output contracts |
| `vitest.contracts.config.ts` | Contract tests — interface invariants |
| `vitest.dom.config.ts` | DOM/component tests |
| `vitest.benchmark.config.ts` | Benchmark utility tests |

---

## Testing Standards

### For Every Bug Fix
A regression test is required that proves:
1. The old failure mode is simulated (reproduce the bug in the test)
2. The new invariant holds (assert the fix works)
3. No new forbidden behavior appears (assert the side cases)

### Test Assertion Rules
- Prefer behavior assertions over exact prose matching
- Do not assert on internal protocol marker strings (they may change)
- Do not special-case known fixture strings in runtime logic
- Use `includes()` not `startsWith()` when checking for hypothesis line prefixes

### Integration Test Rules
- Crash-recovery cleanup query must filter `AND s.status != 'in_progress'`
- Mock `research-data-service` in `full-protocol-suite.test.ts` to prevent real HTTP calls causing FK violations
- Each integration test run needs its own DB isolation

### Golden Cases
- Located under `tests/` with `vitest.golden-cases.config.ts`
- Golden cases verify public-output contracts
- Must not be special-cased
- Status in every completion report: pass / fail / skipped / pending with reason

---

## Benchmark Governance

### The Core Rule
**Fix all known issues first. Run the benchmark ONCE. Score. Done.**

Never run a benchmark between incremental fixes. The correct sequence:
1. Identify ALL fixes needed
2. Apply ALL fixes in code
3. Restart the app
4. Run ONE clean batch collection
5. Score

### Benchmark Authorization
Benchmarks are **user-controlled only**. The user must explicitly say "run the benchmark."

Agents may NOT run benchmarks:
- As a verification step
- Mid-task
- After a fix to confirm it worked
- Autonomously for any reason

### Release Evidence: One Pass, One Receipt

`control-v1` is the frozen causal-cognition stress suite. It is a regression
instrument for mechanism-specific failures, not a generic helpfulness
leaderboard and not proof of ordinary-user quality. Do not edit its prompts in
place. `naturalistic-v1` is separately versioned work and must not be authored
or collected as part of control release validation.

### Naturalistic-v1: real-life application benchmark

The **RESONANCE Naturalistic Benchmark — 25 Core Fixtures** is a distinct,
non-release benchmark for real-world reasoning. It has five tracks of five
fixtures each:

1. Human & Psychological Reasoning
2. Quantitative & Business Reasoning
3. Evidence & Causal Analysis
4. Diagnostic & Organizational Reasoning
5. Symbolic, Emotional & Integrated Reasoning

Each fixture contains an exact public prompt and a private evaluation contract.
During collection, systems receive only the public prompt. The contract is
available only to the scorer. This separation is mandatory: never add contract
content to a collection request, an external-model system prompt, or a public
artifact.

Collection uses only the dedicated track codes `BENCH-NAT1` through
`BENCH-NAT5`; one code maps to one track. A RESONANCE result is scoreable only
when the authoritative public publication record contains a substantive final
public body. Withheld, failed, missing-public-answer, raw-synthesis, and
internal protocol outputs are recorded but unscored.

Naturalistic scoring and reporting are separate from `control-v1`:

```bash
npm run benchmark:naturalistic:collect -- \
  --output benchmarks/naturalistic-v1/runs/<run-id>/outputs \
  --invite-codes BENCH-NAT1,BENCH-NAT2,BENCH-NAT3,BENCH-NAT4,BENCH-NAT5

npm run benchmark:naturalistic:score -- \
  --inputs benchmarks/naturalistic-v1/runs/<run-id>/outputs \
  --output benchmarks/naturalistic-v1/runs/<run-id>/scores

npm run benchmark:naturalistic:report -- \
  --scores benchmarks/naturalistic-v1/runs/<run-id>/scores \
  --output benchmarks/naturalistic-v1/runs/<run-id>/report
```

Naturalistic-v1 results are never release receipts and are not directly
comparable to historical control-v1 scores. Running collection or scoring still
requires explicit user authorization.

For a release, operators run deterministic preflight once, then the one
authorized `benchmark:control:official` collection. Its existing nine-fixture
canary includes the `fac-dev-03` structural witness and emits one immutable
official benchmark receipt. The receipt is the only pre-release live evidence
the release gate accepts. A skipped, resumed, cached, stale, dirty, incomplete,
limited, provenance-mismatched, non-publishable, or cleanup-incomplete receipt
is blocked—not "ready with limitations."

Rerun only after source, configuration, fixture/input, credentials, or test
implementation changes. Never rerun merely for reassurance. After deployment,
run `deployment:confirm` once with the sealed receipt and its `fac-dev-03`
witness session. This is deployment confirmation only; it cannot create or
extend a release approval and it does not rerun the benchmark.

### HARD STOP Rules (non-negotiable)

**Rule 1 — First fixture all-failed:** If the first complete fixture returns `pub=failed`, providers are down. STOP. Tell user. Do not retry.

**Rule 2 — Collector exits 1 (ABORT):** If `collect-track2.ts` exits with code 1 and prints `[T2-A ABORT]`, the run is dead. Do not wipe. Do not resume. Report and wait.

**Rule 3 — App restart during collection:** All in-flight sessions are dead. STOP. Report and wait.

**Rule 4 — No grinding:** Never invoke the collector more than 3 times in a single benchmark session.

**Rule 5 — No scoring a broken run:** If run was aborted or >50% failed sessions, do not score.

**Rule 6 — Run only when explicitly told to.**

---

## Critical: How Sessions Work

`/api/public/run` immediately starts the session server-side, then returns sessionId. The session runs async in the background.

- **A timeout on the HTTP call does NOT mean the session was not created.**
- **A session ID in the state file means that session IS running.** Never create another one for the same fixture.
- Running for 20+ minutes is normal under queue pressure.
- Slow ≠ failed. Never take action because something looks slow.
- If creation "times out" and you retry — you are creating additional live sessions, burning quota.

---

## Track 1 Collection — Complete Procedure

### Pre-execution checklist (ALL required before any command):

1. **Update `bench-runner.mjs` OUTPUT_DIR** — file `.local/bench-runner.mjs` line ~19 — change to a fresh directory name. If OUTPUT_DIR points to existing resonance files, `create` silently skips all fixtures.

2. **Update `report.ts` ALL_MODELS** — file `scripts/benchmarks/competitive/report.ts` line ~40 — must be `["resonance", "gpt-5", "claude-sonnet-4-5"]`. Old values silently drop new models from aggregation.

3. **Clear stale state:** `echo '{"sessions":[]}' > .local/bench-state.json`

4. **Pre-create output directory:** `mkdir -p benchmarks/competitive/outputs-<task-dir>`

### Collection Commands

```bash
# Step 1: Create all 7 sessions — run ONCE
node .local/bench-runner.mjs create

# Step 2: Poll every 2–3 minutes until "All done!"
node .local/bench-runner.mjs poll

# Check state
node .local/bench-runner.mjs status
```

**Absolute rules:**
- Run `create` ONCE. All 7 IDs in state = they are running.
- Never delete state entries. Never clear state and retry.
- Never restart the app while any session has `outputWritten=false` in state.
- "Still running after 20 minutes" → poll in 5 minutes. Not a reason to act.

### Output Format (critical)

`ModelOutput.output` must be a plain string. Never `"output": { "status": ..., "canonicalOutput": ... }`.

### Scoring

```bash
# Copy resonance outputs to scorer default dir
cp benchmarks/competitive/outputs-<task-dir>/resonance--*.json benchmarks/competitive/outputs/

# Score each fixture in parallel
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

### Scorer Configuration

- Flag is `--inputs` (plural) — IS respected; reads from specified directory
- Default if `--inputs` omitted: `benchmarks/competitive/outputs/`
- Judge A default: `gpt-4o-mini` (uses `max_completion_tokens: 1200`)
- Judge B default: `claude-haiku-4-5` (uses `max_tokens: 600`)
- `OPENAI_COMPLETIONS_URL` must be set to Replit modelfarm proxy: `http://localhost:1106/modelfarm/openai/chat/completions` (not `api.openai.com`, not https)
- Track 1 invite code: `BENCH-BASELINE`

### Report Generation

```bash
npx tsx scripts/benchmarks/competitive/report.ts \
  --scores benchmarks/competitive/scores-<task-dir> \
  --output benchmarks/competitive
```

---

## T2-A Batch Collection

Use `.local/t2a-runner.mjs` — NOT `collect-track2.ts --mode t2a-batch` (blocking process, incompatible with bash time limits).

```bash
# Step 1: Dispatch all 15 sessions — run ONCE
node .local/t2a-runner.mjs create

# Step 2: Poll every 2–5 minutes
node .local/t2a-runner.mjs poll

# Check state
node .local/t2a-runner.mjs status
```

- State file: `.local/t2a-state.json`
- Output dir: `benchmarks/competitive/track2/task-<N>/t2a/`
- Session count: 5 fixtures × 3 runs = 15 sessions
- Invite codes: `BENCH-B1`, `BENCH-B2`, `BENCH-B3`, `BENCH-B4` (round-robin, concurrency=4)
- Concurrency constraint: run at ≤5 concurrent — 15 concurrent saturates the 8-slot queue

### T2-A Scoring

```bash
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"
npx tsx scripts/benchmarks/competitive/score-track2.ts \
  --track t2a \
  --base benchmarks/competitive/track2/<task-dir>
```

---

## Track 2-B (Adversarial)

- Verdict field: `verdict` (normalize with `toUpperCase()` before comparison)
- `gpt-5-mini` as judge: `max_completion_tokens` must be 4096+; omit `response_format:json_object`; `finish_reason=length` with null content = thinking budget exhausted
- Each concurrent slot needs its own invite code in pool

---

## Model Compatibility Rules

- `gpt-5-mini` requires `max_completion_tokens` (not `max_tokens`) and rejects `temperature`
- All model strings must come from `model-defaults.ts` — never bare versioned string literals
- `OPENAI_DEFAULT_MODEL="gpt-4o"`, `OPENAI_MINI_MODEL="gpt-5-mini"`
- Anthropic is for emergencies/BYOK only — NOT for benchmark operations

---

## Key Infrastructure

| Resource | Value |
|----------|-------|
| Track 1 invite code | `BENCH-BASELINE` |
| T2-A invite codes | `BENCH-B1`, `BENCH-B2`, `BENCH-B3`, `BENCH-B4` |
| OPENAI_COMPLETIONS_URL | `http://localhost:1106/modelfarm/openai/chat/completions` |
| T2-A provider abort guard | After 6 consecutive `pub=failed`, collector exits 1 immediately |

---

## Track 1 Rescue-Path Output Rule

When a session goes through rescue-path finalization, `synthesized_output` may be stale. Always use `adaptive_intelligence->>'finalPublicAnswer'` as canonical content. Never use `synthesized_output` alone without checking `fpa_len > synth_len`.

---

## Benchmark Comparability Policy

After any methodology change (new judge model, new output format, new fixture set), historical scores are NOT comparable to new scores. State this explicitly in the completion report. Do not compare unless the report explicitly declares comparability.
