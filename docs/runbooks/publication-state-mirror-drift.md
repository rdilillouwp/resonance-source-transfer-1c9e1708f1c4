# Runbook — Publication-state mirror drift & sibling invariant guards

**Pages on-call when:** an operator alert with subject
`[RESONANCE] publication-state drift detected — session #<id> (...)` arrives,
**or** an alert with subject `[RESONANCE] invariant guard tripped — session #<id> (...)`
arrives, or one of the audit codes below appears for the first time.

## Audit codes

### Publication-state mirror-drift family (Task #1033)

| Code | Source | Meaning |
| --- | --- | --- |
| `publication_state_mirror_drift_blocked` | `server/storage.ts` `updateSessionAdaptiveIntelligence` | A caller tried to write `adaptiveIntelligence.publicationState` that disagreed with the persisted `sessions.publication_state` column. The storage layer rejected the mirror write and threw. |
| `publication_state_view_drift_observed` | `server/routes.ts` `/api/public/session/:id/view` | The public viewer saw a stale `adaptiveIntelligence.publicationState` mirror that did not match the column. The column was served (it is authoritative), but the divergence indicates a bypass somewhere upstream. |
| `publication_state_mirror_drift_alert_dispatched` | `server/lib/alerts/mirror-drift-alert.ts` | Records the outcome of the on-call page (dispatched / suppressed by the kill-switch / SMTP-not-configured / send-failed). Written exactly once per `(sessionId, kind)` per process lifetime — subsequent observations within the same process are silently dedup'd in memory and do not write a second audit row. |
| `publication_state_mirror_drift_spike_dispatched` | `server/lib/alerts/mirror-drift-alert.ts` (Task #1040) | Records the outcome of a spike-alert page. The spike alerter piggy-backs on every `dispatchMirrorDriftAlert` call (including the deduped no-op path), counts recent mirror-drift audit rows for the session within `MIRROR_DRIFT_SPIKE_WINDOW_MS` (default 1h), and pages on-call when the count exceeds `MIRROR_DRIFT_SPIKE_THRESHOLD` (default 25). Dedup is per-`(sessionId, wall-clock hour)` so a persistent spike re-pages once per hour, not once per process lifetime. The audit `details` block carries `recentCount`, `threshold`, `windowMs`, and `latestKind`. |

### Sibling invariant-guard family (Task #1036)

These guards live in the same family — they catch upstream regressions at a
boundary, write a loud audit row, and now page on-call via the generalized
`dispatchInvariantGuardAlert` helper. Same dedup-per-(session, kind) semantics.

| Code | Source | Meaning |
| --- | --- | --- |
| `coverage_overwrite_attempted` | `server/storage.ts` `updateSessionAdaptiveIntelligence` (executionCoverage lock — Task #1022) | A caller tried to overwrite the persisted `executionCoverage` record with a divergent payload. The mutation was stripped; the canonical record is preserved. Almost always means a write site outside `computeAndPersistExecutionCoverage` produced a divergent payload. |
| `route_lock_violation_attempted` | `server/storage.ts` `updateSessionAdaptiveIntelligence` (lockedRouteFamily lock — Task #607) | A caller tried to mutate the immutable `lockedRouteFamily` set by the pre-execution classifier. The mutation was stripped; the persisted lock is preserved. Means a downstream code path believes it can re-route the session. |
| `publication_state_mirror_aborted_no_column_write` | `server/lib/runtime/finalization-gate.ts` (both branches) | The column-first write path threw, so the AI-envelope mirror was deliberately skipped to avoid drift. The session is left **without a canonical terminal record** on that branch — this is more severe than a drift, since the column itself never landed. The audit `details.branch` field is one of `hardlock_fail_closed` or `success_terminal_stamp`. |
| `invariant_guard_alert_dispatched` | `server/lib/alerts/mirror-drift-alert.ts` (sibling helper) | Records the outcome of the on-call page for any of the sibling codes above. Same dedup and audit-row semantics as `publication_state_mirror_drift_alert_dispatched`, but written by the generalized helper. The `details.sourceAuditCode` field identifies which guard tripped. |

## Background

`sessions.publication_state` is the single decision authority for whether a
session is `certified`, `advisory`, or `withheld`. The
`adaptiveIntelligence.publicationState` JSON field is a mirror used by some
downstream consumers; it must only ever reflect a successful column write
(see Task #1031). The two audit codes above are tripwires: they should be
unreachable if every write path is correct.

A real alert means a programming bug exists upstream of the guard.

## Triage (≈ 5 minutes)

1. Pull the alert email — it contains `sessionId` and the column-vs-mirror
   diff.
2. Inspect the offending session:
   ```sql
   SELECT id,
          status,
          publication_state,
          publication_reason_code,
          adaptive_intelligence->>'publicationState'    AS mirror_state,
          adaptive_intelligence->>'publicationReasonCode' AS mirror_reason
     FROM sessions
    WHERE id = <SESSION_ID>;
   ```
3. Pull the audit trail for the session:
   ```sql
   SELECT id, action, created_at, details
     FROM audit_logs
    WHERE session_id = <SESSION_ID>
    ORDER BY id;
   ```
   Look for the most recent `updateSessionPublicationState`-adjacent activity
   and any `*_mirror_*` rows.
4. Check whether the column write was attempted at all — a `column_null`
   `mode` in the `publication_state_mirror_drift_blocked` details means a
   caller skipped the canonical column-write path entirely. A `column_mismatch`
   means the caller wrote both, but with different values.

## Likely root causes

- A new code path persists `adaptiveIntelligence.publicationState` directly
  via `updateSessionAdaptiveIntelligence` instead of routing through
  `persistCanonicalTerminalState` / `updateSessionPublicationState`.
- A retry / recovery branch resurrected stale envelope state from a JSON blob
  without clearing the `publicationState` key.
- A migration / backfill wrote to one surface but not the other.

## Fix path

1. Identify the upstream caller (search the codebase for sites that pass
   `publicationState:` to `updateSessionAdaptiveIntelligence`). The only
   sanctioned writers should be the helpers inside
   `server/lib/runtime/finalization-gate.ts`.
2. Route the offender through `persistCanonicalTerminalState` (or the
   equivalent canonical helper) so the column is written first and the
   mirror only receives the value returned by the column-write receipt.
3. For the affected session, decide whether to:
   - Leave it as-is (the column was authoritative; downstream consumers
     reading the mirror were inconsistent until the next write), or
   - Re-run the canonical persist path to refresh the mirror.

## Triage for sibling invariant-guard codes (Task #1036)

These codes share the same recipe — the email body carries a `diff` block
with the relevant fields and the `sourceAuditCode` identifies which guard
fired. Pull the corresponding audit row by `action`:

```sql
SELECT id, action, created_at, details
  FROM audit_logs
 WHERE session_id = <SESSION_ID>
   AND action IN (
     'coverage_overwrite_attempted',
     'route_lock_violation_attempted',
     'publication_state_mirror_aborted_no_column_write'
   )
 ORDER BY id;
```

- `coverage_overwrite_attempted` → `details.existing` is the persisted
  canonical record; `details.rejected` is the divergent payload that was
  stripped. Diff them and find the writer that produced the `rejected`
  payload outside of `computeAndPersistExecutionCoverage`.
- `route_lock_violation_attempted` → `details.existing` is the locked
  route family; `details.rejected` is the attempted mutation. Search for
  the writer passing `lockedRouteFamily:` to
  `updateSessionAdaptiveIntelligence` after the pre-execution classifier
  has already committed.
- `publication_state_mirror_aborted_no_column_write` → `details.branch`
  is `hardlock_fail_closed` or `success_terminal_stamp`. The column-write
  itself failed, so the session has **no canonical terminal record** on
  that branch — this is more severe than mirror drift. Inspect
  `details.reason` for the column-write failure (typically a guard
  rejection inside `updateSessionPublicationState`) and decide whether to
  re-run finalization manually after fixing the upstream input.

## Knobs

- `OPS_ALERT_EMAIL` (preferred) / `ADMIN_EMAIL` (fallback) — recipient.
- `MIRROR_DRIFT_ALERTS_DISABLED=1` — kill-switch for the original
  publication-state mirror-drift alerts (Task #1033).
- `INVARIANT_GUARD_ALERTS_DISABLED=1` — kill-switch for the sibling
  invariant-guard alerts (Task #1036). Use only while a known-loud
  upstream bug is being fixed; the audit row is still recorded.
- `MIRROR_DRIFT_SPIKE_ALERTS_DISABLED=1` — kill-switch for the spike
  alerter (Task #1040). The spike audit row is still recorded with
  `dispatched: false` and a `disabled by env` reason.
- `MIRROR_DRIFT_SPIKE_THRESHOLD` — integer override for the spike
  threshold (default 25 trips). Spike alerts fire when the recent
  per-session count strictly exceeds this value.
- `MIRROR_DRIFT_SPIKE_WINDOW_MS` — integer override for the recent
  window in milliseconds (default 3600000 = 1h).

## Notes

- The alert helper dedupes per `(sessionId, kind)` within one process — a
  chatty viewer loop on a single drifted session pages on-call once, not
  once per request. A persistent re-occurrence after a process restart
  re-pages, by design.
- The Task #1040 spike alerter is the second line of defense against the
  per-process dedup hiding a persistent regression: every drift
  observation (including the deduped no-op path) checks the recent-window
  count for that session and pages on-call again if it crosses the
  threshold. Spike pages are dedup'd per `(sessionId, wall-clock hour)`
  so a sustained spike re-pages every hour until the upstream bug is
  fixed, while a brief burst pages at most once.
- If SMTP is unconfigured the dispatch is a no-op; the
  `publication_state_mirror_drift_alert_dispatched` audit row (mirror-drift
  family) **and** the `invariant_guard_alert_dispatched` audit row (sibling
  invariant-guard family) will both record `dispatched: false` with
  `reason: "SMTP not configured"`. The audit row is always written even
  when no email goes out, so the missed page is still observable.
- In the `invariant_guard_alert_dispatched` row, `details.task` records the
  **originating guard's task id** (e.g. 607 for the route lock, 1022 for
  the coverage lock, 1031 for the finalization-gate column-write abort) —
  not the alert-wiring task (#1036). Use `details.sourceAuditCode` to
  identify which guard fired.
