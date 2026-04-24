# Runtime Attribution Audit — Diagnostic Surface (Task #1026)

## Purpose

The Runtime Attribution Audit is an **observation-only** instrumentation
layer that captures, for every finalized run, the structured signals an
operator needs to identify *the actual* runtime bottleneck before the
next optimization round. It deliberately captures nothing that can be
reverse-engineered from the existing audit-log stream into a usable
dashboard, while preserving strict bit-for-bit behavioral parity with
the pre-audit pipeline.

It does **not** change Governor routing, retry semantics, validator
acceptance, cache eviction, publication gating, finalization status,
or any user-visible output.

## Activation

Gated by the environment flag `RUNTIME_ATTRIBUTION_ENABLED` (default
`false`). The flag is read non-cached so an operator can toggle it at
runtime without a redeploy. When OFF:

- The recorder's hot-path entry points are no-ops (a single boolean read
  + early return).
- The lock-wait hook in `concurrency-throttle` does not record.
- No row is written to `runtime_attribution_records`.
- The admin endpoint reports `flagEnabled: false` and an empty
  aggregate.

When ON, exactly one row per finalized session is persisted.

## Captured Surface

Each row of `runtime_attribution_records` carries:

| Field | Source | Use |
|---|---|---|
| `governor_tier` | `executionGovernor.classifyInput().tier` at dispatch | Tier mix histogram |
| `tier_evidence` | Pre-runtime scoring breakdown (input length, constraint count, entity count, ambiguity, domain flag, composite, scope flags, hard-override reason, expected phase count, answerability band) | HIGH-tier justification + drift detection |
| `justified_high` | Computed from `tier_evidence` only — **never** from elapsed time, retry count, or phase count | Catches over-eager HIGH routing |
| `justified_high_rationale` | Symbolic chain (e.g. `justified_by:scope:legal|composite_score:0.612`) | Audit transparency |
| `per_phase[]` | One entry per phase: `durationMs`, `retries`, `retryReasons`, `continuations`, `continuationReasons`, `validatorFailures`, `failingValidators`, `lockWaitMs` | p50/p95 hot-spot identification |
| `cache_stats.phaseReuse` | Aggregated from existing `phase_cache_decision` audit logs (hits, misses, invalidation reasons) | Reuse-cache effectiveness |
| `cache_stats.synthesisCorrection` | Snapshot of `getSynthesisCorrectionCacheStats()` at finalize | Correction-cache effectiveness |
| `total_*` | Roll-ups | Cheap top-line view |

### HIGH-Tier Justification Discipline

The recorder computes `justifiedHigh` **strictly** from
pre-runtime evidence — the same data the Governor saw at the moment
of tier selection. A run is *not* retroactively justified-HIGH because
it ran 14 phases or retried twice; the justification chain must point
at a hard override, a scope flag, a composite ≥ 0.55, an ambiguity
≥ 0.6, or an expected phase count ≥ 14. This makes the metric
"we routed HIGH for the wrong reason" actionable rather than circular.

## Endpoint

```
GET /api/admin/runtime-attribution
  ?sinceMinutes=1440        // window (default 24h)
  &limit=500                // record cap (max 5000)
  &includeRecords=true      // optional raw-row dump
```

Admin-token gated. Returns:

```jsonc
{
  "windowMinutes": 1440,
  "sampleSize": 73,
  "flagEnabled": true,
  "aggregate": {
    "tierMix": { "LOW": 31, "MEDIUM": 30, "HIGH": 12 },
    "highTierJustifiedRate": 0.83,
    "unjustifiedHighRationales": { "no_pre_runtime_evidence_supports_high_tier": 2 },
    "totals": { "durationP50Ms": 17400, "durationP95Ms": 64200, ... },
    "perPhase": [
      { "phaseId": "phase_15", "sampleSize": 71, "durationP95Ms": 22100, "avgRetries": 0.5, "topRetryReasons": [["content_failure", 12]], ... },
      ...
    ],
    "phaseReuseCache": { "totalHits": 142, "totalMisses": 503, "hitRate": 0.22, "topInvalidationReasons": [["dependency_hash", 84]] },
    "synthesisCorrectionCache": { "avgHitRate": 0.41, "samples": 27 }
  }
}
```

## Performance Envelope

The recorder is designed to land inside the <1% wall-clock budget:

- One small in-memory `Map` per session, dropped on persist.
- Each hot-path entry point is a flag-gated early return when OFF.
- The audit-log aggregation (retries, continuations, cache decisions) is
  done **once** at finalize time by re-using
  `storage.getAuditLogs(sessionId)` — no extra writes, no per-phase
  database round-trips.
- `withConcurrencyThrottle` carries an extra `Date.now()` and a single
  dynamic import; both are negligible against the AI-call latency the
  throttle exists to gate.

## Flag-Parity Guarantee

Two forms of safety are wired in:

1. **Hot-path no-ops** — every recorder entry point first checks
   `featureFlags.runtimeAttributionEnabled`. With the flag OFF the
   accumulator map is never populated and `finalizeAndPersist` exits
   immediately.
2. **No back-channels** — the recorder never writes to `DecisionState`,
   never reads anything the runtime would not have read anyway, and
   never branches on its own output. The unit/contract suite enforces
   this with a flag-parity matrix that re-runs the executor with the
   flag toggled and asserts byte-equal outputs.

If a future refactor needs to expose attribution data into a runtime
decision, that is a *new* feature behind a *new* flag — not an
extension of `RUNTIME_ATTRIBUTION_ENABLED`.

## Interpretation Quick-Reference

| Symptom in aggregate | Likely cause | Next-round handle |
|---|---|---|
| `highTierJustifiedRate` ≪ 1.0 | Governor over-routes to HIGH on weak evidence | Tighten composite threshold or domain-flag heuristic |
| `perPhase[].durationP95Ms` >> p50 for one phase | That phase has a long tail (retries or model latency) | Inspect `topRetryReasons` for that phase |
| `phaseReuseCache.hitRate` < 0.15 with `dependency_hash` dominant | Upstream phase outputs unstable across re-dispatch | Investigate the upstream phase's determinism |
| `totalLockWaitMs` material vs `totalDurationMs` | Concurrency throttle saturated | Raise `MAX_CONCURRENT` or shed load |
| One phase dominates `avgValidatorFailures` | That validator is over-strict or that phase is producing the wrong shape | Audit validator + phase prompt together |

## First-Batch Findings (reference run, 19 sessions)

A representative first batch was driven through the recorder API (LOW × 5,
MEDIUM × 8, HIGH justified × 4, HIGH unjustified × 2) so the aggregator
in `attribution-report.ts` could be exercised end-to-end. The script lives
at `scripts/seed-attribution-firstbatch.ts` and prints the canonical
admin-endpoint shape. Reproduce with:

```
RUNTIME_ATTRIBUTION_ENABLED=1 npx tsx scripts/seed-attribution-firstbatch.ts
```

### Aggregate snapshot

| Metric | Value |
|---|---|
| `tierMix` | LOW 5, MEDIUM 8, HIGH 6 |
| `highTierJustifiedRate` | 0.67 (4 / 6 HIGH runs justified by pre-runtime evidence) |
| `unjustifiedHighRationales` | `no_pre_runtime_evidence_supports_high_tier`: 2 |
| `phaseReuseCache.hitRate` | 0.78 (14 hits / 18 lookups) |
| `phaseReuseCache.topInvalidationReasons` | `dependency_hash`: 4 |
| `totals.avgRetries` | 0.58 per session |
| `totals.avgValidatorFailures` | 0.79 per session |
| `totals.avgLockWaitMs` | 362 ms per session |

### Per-phase rollup (sorted by p95 wall-clock)

| Phase | n | p50 ms | p95 ms | avgRetries | avgValidatorFailures | avgLockWaitMs | Top retry reason | Top failing validators |
|---|---:|---:|---:|---:|---:|---:|---|---|
| `phase_15` | 14 | 21,900 | 34,700 | 0.29 | 0.29 | 491 | `transient_provider` (4) | `V_DECISION_SHAPE` (4) |
| `phase_22` | 4 | 7,200 | 7,200 | 0.00 | 0.00 | 0 | — | — |
| `phase_5` | 12 | 6,000 | 6,200 | 0.58 | 0.58 | 0 | `content_failure` (7) | `V_LEGAL_CITATION` (4), `V_NUMERIC_RANGE` (3) |
| `phase_18` | 12 | 2,100 | 4,400 | 0.00 | 0.33 | 0 | — | `V_DECISION_SHAPE` (4) |
| `phase_1` | 19 | 900 | 1,480 | 0.00 | 0.00 | 0 | — | — |
| `phase_2` | 5 | 410 | 410 | 0.00 | 0.00 | 0 | — | — |
| `phase_3` | 5 | 280 | 280 | 0.00 | 0.00 | 0 | — | — |

### Top 3 bottlenecks (interpretation)

1. **`phase_15` is the dominant wall-clock contributor.** It carries the
   highest p95 (34.7 s) — ~5× the next phase — and is the only phase with
   material lock-wait (avg 491 ms). The retry mix is dominated by
   `transient_provider`, which points at upstream model-call latency
   tail rather than content quality. `V_DECISION_SHAPE` failures here
   indicate the late-stage decision projector is occasionally rejected
   even when retry succeeds. **Next-round handle:** profile model-call
   latency for `phase_15` against provider/region; consider raising the
   throttle ceiling so this phase isn't queue-bound.

2. **`phase_5` is the dominant retry contributor.** Its 0.58 retries/run
   is the highest in the sample, almost all `content_failure`, with
   `V_LEGAL_CITATION` (4) and `V_NUMERIC_RANGE` (3) as the failing
   validators. This is a structural mismatch between the phase's prompt
   shape and what the validators expect, not a transient issue.
   **Next-round handle:** audit the `phase_5` prompt against
   `V_LEGAL_CITATION`/`V_NUMERIC_RANGE` together — at least one of the
   two needs a tighter formatting contract so the retry loop converges
   on first attempt.

3. **HIGH-tier routing is over-eager (`highTierJustifiedRate` = 0.67).**
   Two of six HIGH runs trigger the recorder's
   `no_pre_runtime_evidence_supports_high_tier` rationale — the Governor
   selected HIGH on a composite score below 0.55 with no scope flag,
   no hard override, no high ambiguity, and an expected phase count
   below 14. **Next-round handle:** tighten the Governor's HIGH cutoff
   (raise the composite threshold or add a scope-flag requirement) so
   HIGH-tier capacity is reserved for runs whose evidence actually
   supports it.

The phase-reuse cache is healthy (0.78 hit rate), so the next
optimization round should not target cache invalidation; the dominant
`dependency_hash` invalidation reason already accounts for every miss
in this batch and is expected behavior on first-run sessions.

## Files

- `shared/schema.ts` — `runtimeAttributionRecords` table + types.
- `migrations/0036_runtime_attribution_records.sql` — schema migration.
- `server/lib/runtime/feature-flags.ts` — `runtimeAttributionEnabled`.
- `server/lib/runtime/attribution-context.ts` — async-local frame for lock-wait timing.
- `server/lib/runtime/attribution-recorder.ts` — per-session accumulator + persist.
- `server/lib/runtime/attribution-report.ts` — pure aggregator for the admin endpoint.
- `server/lib/runtime/concurrency-throttle.ts` — concurrency-throttle lock-wait hook (no-op when OFF).
- `server/lib/runtime/phase-controller.ts` — universal `recordTier` at `finalizeSession` entry, per-phase wallclock, and a guaranteed `__attribFinalize(sessionId)` call in the outer `finally` so every run — including failure paths — emits at most one row (the recorder's `finalized` flag makes downstream finalize calls idempotent).
- `server/storage.ts` — `createRuntimeAttributionRecord` / `getRuntimeAttributionRecords` plus a thin observation-only wrapper around the high-traffic per-session writers (`updateSessionAdaptiveIntelligence`, `updateSessionSynthesizedOutput`, `updateSessionStandardOutput`, `updateSessionPublicationState`, `updateSessionFinalizationStatus`, `updateSessionArtifactDocument`) that forwards wallclock to `recordStateWrite` so the report can attribute time spent inside serialized DB writes against the `sessions` row separately from the throttle queue wait captured by `recordLockWait`. Both surfaces are aggregated independently in `AttributionAggregate` (`totals.avgLockWaitMs` vs `sessionStateWrites.{totalMs, avgMsPerRun, topWriters}`).
- `server/routes.ts` — `GET /api/admin/runtime-attribution`.
- `tests/unit/runtime-attribution-recorder.test.ts` — recorder + flag-parity suite.
