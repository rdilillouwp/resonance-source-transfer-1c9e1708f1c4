# Benchmark & Output-Diff Contract — Task #912

This file is the **single source of truth** every downstream speed or
correctness task must follow. Do not invent your own benchmark format,
your own fixture suite, or your own definition of "unchanged output." If
this contract does not cover something you need, extend the contract here
**first**, then update the harness and diff tool. Never fork it.

## What lives where

| Concern | Path |
| --- | --- |
| Canonical fixture suite | `benchmarks/fixtures/v1/` |
| Frozen report schema | `scripts/benchmarks/types.ts` |
| Harness runner | `scripts/benchmarks/run-suite.ts` |
| Output-diff tool | `scripts/benchmarks/diff-reports.ts` |
| Captured baseline (the reference) | `benchmarks/baseline/` |
| This contract | `benchmarks/CONTRACT.md` |

## How a downstream task uses this

1. **Capture a candidate report** by running the harness against your
   branch with the same fixtures version as the baseline:
   ```
   tsx scripts/benchmarks/run-suite.ts \
     --fixtures benchmarks/fixtures/v1 \
     --output /tmp/candidate-report \
     --invite-code $BENCH_INVITE_CODE
   ```
2. **Diff against the baseline:**
   ```
   tsx scripts/benchmarks/diff-reports.ts \
     benchmarks/baseline /tmp/candidate-report
   ```
   For CI / machine consumers, add `--json` to receive the full diff
   list as a single JSON object on stdout (exit codes are unchanged).
3. **A material regression is any of the following — diff exits 1:**
   - A required canonical synthesis field disappears.
   - A validator pass/fail flips on any phase that ran in both reports.
   - The `delivery_tier` changes for any fixture.
   - The `publication_outcome` flips between `CERTIFIED` /
     `PROVISIONAL` / `FAILED` / `WITHHELD`.
   - The `confidence_band` category (high / medium / low) changes.
   - `core_risk_present`, `reasoning_present`, or
     `next_action_present` flips from `true` to `false`.
   - `fixtures_version` differs from the baseline (means the fixture
     suite was modified — re-baseline first, do not compare across
     versions).
   - The candidate contains any `scaffold_pending_regeneration` record.

## Tolerance bands

| Concern | Tolerance |
| --- | --- |
| Retry count per phase | ±1 |
| Aggregate retry count | ±1 × phase count |
| Total wall-clock duration | not used for correctness — speed checks consult the aggregate report directly |
| Prose wording | unrestricted — the diff tool never inspects raw prose |

## Speed claims (downstream perf tasks)

The harness records `total_duration_ms` per run and per-tier p50 / worst
in the aggregate report. A speed task that claims "X% faster" must:

1. Capture an "optimized" report on its branch.
2. Capture a "kill-switched" report on the same branch by setting the
   relevant `BENCH_DISABLE_*` env flags so its optimization is disabled
   (see harness header for the canonical flag set).
3. Show that the optimized aggregate `total_duration_ms_p50` per tier is
   strictly lower than the kill-switched aggregate, **and** that
   `diff-reports.ts --mode strict` between the two reports exits 0
   (i.e. no correctness regression was introduced by the optimization).

The harness records the active kill-switch set on every report, so an
auditor can verify which knobs were on/off.

## Adding a new kill switch

If a downstream task adds a new optimization, it must:

1. Add the env-flag name to `KILL_SWITCH_ENV_KEYS` in
   `scripts/benchmarks/run-suite.ts`.
2. Wire the runtime branch behind the flag (off by default).
3. Append the new flag to this contract under "Kill switches".

### Kill switches (canonical list)

| Env var | Disables |
| --- | --- |
| `BENCH_DISABLE_PARALLEL` | Cognitive parallelism |
| `BENCH_DISABLE_CACHING` | Result / phase output caching |
| `BENCH_DISABLE_COALESCING` | In-flight provider request coalescing (Task #907); identical concurrent calls share one upstream execution. Also disabled by `COALESCING_DISABLED=1` for runtime ops toggling. |
| `BENCH_DISABLE_FAST_PATHS` | Deterministic validator format/truncation fast-paths (Task #909); when set, every phase output goes straight to the full validator. Operator alias: `VALIDATOR_FASTPATHS_DISABLED=1`. |
| `BENCH_DISABLE_PACKING` | Inter-phase context packing (Task #908); when set, downstream phases receive the full canonical upstream narrative (the pre-task baseline) instead of the canonical packed handoff, and `phase_handoff_packed` audit rows record `packing_enabled: false` |
| `BENCH_DISABLE_DYNAMIC_TOKENS` | Per-phase dynamic max-token budget (Task #902); reverts to flat 25 000 main / 16 000 continuation reservation |
| `BENCH_DISABLE_PER_PHASE_COGNITIVE` | Per-phase cognitive-pipeline toggle (Task #902); forces cognitive pipeline enabled for every phase regardless of override |
| `BENCH_DISABLE_PHASE_REUSE` | Same-session phase result reuse on retry/resume (Task #906); also disabled by `PHASE_REUSE_DISABLED=1` and the legacy `BENCH_DISABLE_CACHING=1` |
| `PROVIDER_KEEPALIVE_DISABLED` | Explicit undici Agent / global dispatcher install (Task #950); falls back to Node's default dispatcher and removes the `keepalive: true` flag from raw provider fetches. |

### Provider keep-alive pool tunables (Task #950)

These are **not** kill switches — they are tunables for the explicit
`undici.Agent` installed in `server/lib/runtime/providers/keepalive-transport.ts`.
All values are read at process start (one source of truth lives in that
module's `DEFAULT_CONFIG`). Set `PROVIDER_KEEPALIVE_DISABLED=1` to
disable the pool entirely.

| Env var | Default | Meaning |
| --- | --- | --- |
| `PROVIDER_KEEPALIVE_CONNECTIONS` | `64` | Max concurrent connections per origin. |
| `PROVIDER_KEEPALIVE_TIMEOUT_MS` | `60000` | Idle keep-alive timeout before a socket is closed. |
| `PROVIDER_KEEPALIVE_MAX_TIMEOUT_MS` | `600000` | Hard upper bound for keep-alive negotiated with the server. |
| `PROVIDER_KEEPALIVE_HEADERS_TIMEOUT_MS` | `30000` | Max wait for response headers. |
| `PROVIDER_KEEPALIVE_BODY_TIMEOUT_MS` | `300000` | Max wait for response body (LLM completions can be slow). |
| `PROVIDER_KEEPALIVE_PIPELINING` | `1` | HTTP/1.1 pipelining factor. `1` = no pipelining (safe default). |

Live socket pressure can be observed via `getKeepAlivePoolMetrics()`
exported from `server/lib/runtime/providers`.

## Provider coalescer telemetry (Task #907 / #948)

The in-flight provider coalescer emits two observability surfaces:

1. **Per-call structured log line** — a single `console.log` JSON line
   tagged `provider_coalescer_call`, emitted on every settle (success
   or failure) by `server/lib/runtime/providers/coalescer.ts`. Fields:
   `fingerprintHash`, `coalesced`, `coalescedWaiterCount`, `latencyMs`,
   `provider`, `model`, `phaseId`, `subcallType`, `attempt`, `ok`.
   Disabled by default to keep test logs clean; enable with
   `PROVIDER_COALESCER_LOG=1`. The bench harness's strict-equality diff
   already strips telemetry lines, so enabling this in benchmark runs
   is safe.
2. **Aggregate metrics** — `getCoalescerMetrics()` /
   `resetCoalescerMetrics()` from `server/lib/runtime/providers`,
   surfaced over admin-only HTTP at
   `GET /api/admin/coalescer-metrics` and
   `POST /api/admin/coalescer-metrics/reset`, and rendered live on the
   admin Insights Hub under the **Coalescing** tab. Counters are
   process-local and reset on deploy or via the Reset button.

## Re-baselining

The baseline is **not** regenerated on every task. It is regenerated
only when:

- `fixtures_version` is bumped (new or modified fixture).
- `REPORT_SCHEMA_VERSION` is bumped (new required report field).
- A previous task intentionally changes runtime behavior in a way that
  is contractually accepted (publication outcome change, new validator
  outcome, etc.) — that task must also update the baseline in the same
  PR and reference this section.

In all other cases, downstream tasks compare to the existing baseline.
