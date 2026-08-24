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
| Output-diff tool (canonical fields) | `scripts/benchmarks/diff-reports.ts` |
| Structural-equivalence comparator (Task #1171) | `scripts/benchmarks/structural-comparator.ts` |
| I1–I8 invariant checker (Task #1171) | `scripts/benchmarks/bench-pipeline-invariants.ts` |
| Failure-pattern reporter (Task #1171) | `scripts/benchmarks/failure-patterns.ts` |
| Captured baseline (the reference) | `benchmarks/baseline/` |
| This contract | `benchmarks/CONTRACT.md` |

## Separately-versioned naturalistic benchmark

`naturalistic-v1` is the **RESONANCE Naturalistic Benchmark — 25 Core
Fixtures**. It measures real-life reasoning across five tracks and is not a
revision of the canonical `fixtures/v1` suite.

| Concern | Naturalistic-v1 path |
| --- | --- |
| Frozen fixture prompts and private contracts | `scripts/benchmarks/naturalistic-v1/fixtures.ts` |
| Fixture/provenance validation | `scripts/benchmarks/naturalistic-v1/contracts.ts` |
| Isolated collector | `scripts/benchmarks/naturalistic-v1/collect-naturalistic-v1.ts` |
| Private-contract scorer | `scripts/benchmarks/naturalistic-v1/scorer.ts` |
| Naturalistic-only report | `scripts/benchmarks/naturalistic-v1/report.ts` |
| Run artifacts | `benchmarks/naturalistic-v1/runs/<run-id>/` |

### Non-comparability boundary

Never mix naturalistic-v1 inputs, outputs, scores, reports, invite codes, or
release evidence with `control-v1`. Naturalistic results are not control
baselines and do not satisfy a control release gate. `control-v1` remains
frozen unless its own governing versioning process explicitly changes it.

### Input, output, and scoring rules

1. A benchmarked system receives only the exact public `prompt` field. The
   private evaluation contract is never included in a collection request.
2. Each of the five tracks maps only to its dedicated invite code:
   `BENCH-NAT1` through `BENCH-NAT5`. The collector rejects other invite codes
   for a RESONANCE collection.
3. A RESONANCE artifact is scoreable only when the authoritative public
   publication record is substantive and contains the final public body.
   Raw synthesis, phase output, internal protocol text, withheld results,
   failed results, and missing-public-answer results are visible artifacts but
   are not scoreable.
4. Each artifact carries prompt, contract, and output hashes. The scorer
   rejects an artifact whose hashes no longer match the frozen fixture.
5. A judge failure, missing judge credential, or invalid judge response never
   becomes a fabricated score; it remains visible as unscored.

### Naturalistic command sequence

Only run this sequence when a benchmark collection or scoring run is explicitly
authorized. Use a fresh output directory each time.

```bash
# Collection creates one JSON artifact per model and fixture.
npm run benchmark:naturalistic:collect -- \
  --output benchmarks/naturalistic-v1/runs/<run-id>/outputs \
  --invite-codes BENCH-NAT1,BENCH-NAT2,BENCH-NAT3,BENCH-NAT4,BENCH-NAT5

# Scoring makes judge calls using the private fixture contracts.
npm run benchmark:naturalistic:score -- \
  --inputs benchmarks/naturalistic-v1/runs/<run-id>/outputs \
  --output benchmarks/naturalistic-v1/runs/<run-id>/scores

# Reporting aggregates only naturalistic score artifacts.
npm run benchmark:naturalistic:report -- \
  --scores benchmarks/naturalistic-v1/runs/<run-id>/scores \
  --output benchmarks/naturalistic-v1/runs/<run-id>/report
```

## How a downstream task uses this

1. **Capture a candidate report** by running the harness against your
   branch with the same fixtures version as the baseline:
   ```
   tsx scripts/benchmarks/run-suite.ts \
     --fixtures benchmarks/fixtures/v1 \
     --output /tmp/candidate-report \
     --invite-code "$(printf '%s' "$BENCHMARK_INVITE_CODES" | cut -d, -f1)"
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
| `BENCH_DISABLE_RETRY_BACKOFF` | Exponential back-off between transient-error retries (Task #1491); when set, retries start immediately with no delay. Non-cached — effective immediately without process restart. |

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

## Pipeline invariant enforcement (Task #1171, extended by #1178)

The bench harness now enforces nine structural invariants (**I1–I9**)
on every captured run. The invariants mirror the runtime A1–A5
assertions in `server/lib/runtime/output/assert-pipeline-invariants.ts`
(Task #1170) and add four bench-only extensions that exercise signals
only observable post-capture. The `pipeline_structural_fields` block on
every per-run record (added in `REPORT_SCHEMA_VERSION` 1.2.0; the
`suppressed_candidates_count` field gained a public source in
1.3.0 — see Task #1178) is the input to the checker.

### Invariant catalog

| Code | Description |
| --- | --- |
| `I1_PUBLICATION_STATE_INVALID` | `publication_state` must be in the canonical 4-vocab `{certified, advisory, withheld, failed}`. |
| `I2_PUBLICATION_REASON_CODE_MISSING` | `publication_reason_code` must be a non-empty string whenever `publication_state` was observed. |
| `I3_WITHHELD_CAUSES_EMPTY` | When `publication_state="withheld"` and the reason code is policy-driven (not `WITHHELD_EMPTY_OR_INVALID`), `withheld_causes` must be non-empty (or the reason itself must be in the policy allowlist). |
| `I4_BODY_STATE_INCONSISTENT` | Body↔state coherence: `withheld` ⇒ body byte-equals `CANONICAL_WITHHOLD_BODY`; `failed` ⇒ body byte-equals `FAILURE_ENVELOPE_FINAL_ANSWER`; `certified`/`advisory` ⇒ body non-empty AND ≠ either envelope. |
| `I5_CHOSEN_SOURCE_MISSING_OR_INVALID` | `chosen_source` (gate metadata) must be in `{synth, baseline, recovery, none}`. |
| `I6_CANDIDATE_COUNT_INVALID` | `candidate_count` must be a non-negative integer; on `certified`/`advisory` it must be ≥ 1. |
| `I7_CONFIDENCE_TIER_INVALID` | `confidence_tier` (when emitted) must be one of `{none, low, medium, high}`. |
| `I8_SOURCE_ANSWER_TYPE_INCOHERENT` | Locked coherence: `source_answer_type="runtime_error"` ⇔ `publication_state="failed"` (bi-directional — failure envelope's only legitimate origin is a runtime error); `source_answer_type="safety_refusal"` ⇒ `publication_state="withheld"` (forward only — withheld also legitimately accepts `empty_or_invalid` and `substantive_answer` per validator-blocking paths). |
| `I9_SUPPRESSED_CANDIDATES_INVALID` | `suppressed_candidates_count` (Task #1178 redacted public field) must be a non-negative integer when observed. A non-zero count outside the policy-withhold lane (`WITHHELD_SAFETY_REFUSAL` / `WITHHELD_VALIDATOR_BLOCKING` / `WITHHELD_CROSS_PHASE_CONTRADICTION`) is a contract regression — the runtime resolver only attaches `suppressedCandidates` on those policy-driven paths. |

Every invariant additionally has a `*_NOT_OBSERVABLE` sibling that the
checker emits when the necessary field was not exposed by the running
server (e.g. the `/sessions/:id/public-response` endpoint returned 404
because `publicResponseV2` is disabled). Not-observable notes are
informational and never cause a non-zero exit.

### Tooling

```bash
# Apply I1–I8 to a captured report bundle.
tsx scripts/benchmarks/bench-pipeline-invariants.ts benchmarks/baseline [--json]

# Compare two report bundles for structural drift.
tsx scripts/benchmarks/structural-comparator.ts benchmarks/baseline /tmp/candidate-report [--json]

# Aggregate failure patterns from a captured bundle (always exits 0).
tsx scripts/benchmarks/failure-patterns.ts benchmarks/baseline [--json]
```

Exit codes (mirror `diff-reports.ts`):

| Code | Meaning |
| --- | --- |
| 0 | No violations / structural drift |
| 1 | At least one I-violation or strict structural diff |
| 2 | Baseline contains scaffold record(s); regenerate first |
| 3 | Harness/CLI error |

### Structural-equivalence comparator

Strict-equality fields (any drift → severity `strict`, exit 1):

- `publication_state`
- `publication_reason_code`
- `chosen_source`
- `candidate_count_positive` (locked semantic — flips between
  positive and zero candidate counts; raw `candidate_count` numeric
  drift is informational only)
- `confidence_tier` (when both sides observed it)
- `posture` (`PublicResponse.confidencePosture` —
  `not_enough_signal | useful_but_conditional | strongly_supported`)
- `body_equals_withhold_envelope` / `body_equals_failure_envelope`
- `source_answer_type`
- `withheld_causes` / `advisory_causes` (multiset equality)
- `suppressed_candidates_present` (audit-presence regression — when
  both sides observed it, a flip is a structural change on the
  policy-withhold path; see Task #1178)

Tolerated fields (informational, never gate the suite):

- `candidate_count` (raw numeric drift while
  `candidate_count_positive` is unchanged)
- `body_length` (delta within ±20% is silent; >20% emits an info diff)
- `fallback_used`

Fields that are `null` on either side are treated as "not observable
on this capture" and skipped (matches the not-observable convention
used by `bench-pipeline-invariants.ts`).

### Failure-pattern reporter

`failure-patterns.json` carries:

- per-state distribution + the histograms documented above,
- a `rates` block with explicit ratios over the captured population:
  `certified_rate`, `advisory_rate`, `withheld_rate`, `failed_rate`,
  `baseline_used_rate`, `synth_used_rate`, `fallback_used_rate`,
  `candidate_count_zero_rate` (each paired with its raw count),
- a `candidate_count_zero_fixtures[]` cluster listing every fixture
  whose `candidate_count_positive === false`, with its withhold
  reason / cause context attached,
- a `withhold_cause_breakdown[]` array sorted by count desc (ties
  broken alphabetically),
- the existing per-fixture summary and I-violation histogram.

`run-suite.ts` also prints a `formatFailurePatternsSummary` block to
the bench-capture console — a compact human-readable summary of the
above signals that surfaces emerging patterns without needing to crack
open the JSON.

### `run-suite.ts` wiring

The bench harness performs three gates after every capture:

1. **Per-run I-checker** — applies I1–I8 to each `pipeline_structural_fields`
   block and records violations on the per-run JSON.
2. **Failure-pattern report** — non-gating; writes
   `failure-patterns.json` and prints the summary block.
3. **Structural-equivalence comparison vs baseline** — runs
   `compareReportDirectories(baseline, candidate)` after the suite.
   Strict diffs force the suite exit code to 1. Skipped automatically
   when `--no-compare`, when the candidate dir IS the baseline (we are
   re-baselining), when the baseline runs dir is missing, or when the
   baseline contains scaffold records (logged warning, no failure).

The full suite exits with code 1 if any captured run violated an
invariant **or** the structural comparator emitted any strict diff.

### What is NOT enforced from the public surface

One runtime invariant is intentionally **not** mirrored on the bench
side because the underlying signal is not exposed by the public HTTP
surface:

1. **Runtime A4 (`A4_SYNTH_MISMATCH`)** — column-write persistence-mode
   invariant on the `synthesized_output` storage column (must be
   `preserve_and_mark_stale` whenever `chosenSource ≠ "synth"` so a
   non-synth body cannot land in the synth column). This is a server-side
   write-time invariant on the persistence layer; the persistence mode is
   never serialized over `/status` or `/sessions/:id/public-response`.
   Bench captures cannot observe it. The runtime A4 assertion enforces
   it at write time inside the server (Task #1170) and there is no
   bench-side I-code analogue. The bench's I5 (`chosen_source` vocab)
   and I8 (state↔source coherence) cover the publicly observable
   half of the A1/A4 contract pair.

(Task #1178 retired the previous second entry: `suppressed_candidates_count`
is now exposed publicly as a redacted COUNT integer — no token list, no
bodies — on `/api/public/status`, and the bench-side I9 invariant verifies
it on every captured run. The full suppressed-candidate ARRAY remains
admin-only; only the count rides the public surface.)

If a future task moves any other signal onto the public surface, add the
matching I-code (with its `_NOT_OBSERVABLE` sibling) and bump
`REPORT_SCHEMA_VERSION`.

### Re-baselining for invariant changes

If you intentionally change a runtime invariant (add a new I-code,
relax a vocab, accept a new envelope body), you must:

1. Update the runtime assertion module if applicable.
2. Update `bench-pipeline-invariants.ts` and the catalog above.
3. Bump `REPORT_SCHEMA_VERSION` if the structural-fields block shape
   changed.
4. Re-baseline with `bench-capture` against a server running the new
   runtime so the new invariants are exercised end-to-end.
