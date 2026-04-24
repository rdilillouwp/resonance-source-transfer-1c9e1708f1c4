# Runbook — Publication-state mirror drift

**Pages on-call when:** an operator alert with subject
`[RESONANCE] publication-state drift detected — session #<id> (...)` arrives,
or one of the audit codes below appears for the first time.

## Audit codes

| Code | Source | Meaning |
| --- | --- | --- |
| `publication_state_mirror_drift_blocked` | `server/storage.ts` `updateSessionAdaptiveIntelligence` | A caller tried to write `adaptiveIntelligence.publicationState` that disagreed with the persisted `sessions.publication_state` column. The storage layer rejected the mirror write and threw. |
| `publication_state_view_drift_observed` | `server/routes.ts` `/api/public/session/:id/view` | The public viewer saw a stale `adaptiveIntelligence.publicationState` mirror that did not match the column. The column was served (it is authoritative), but the divergence indicates a bypass somewhere upstream. |
| `publication_state_mirror_drift_alert_dispatched` | `server/lib/alerts/mirror-drift-alert.ts` | Records the outcome of the on-call page (dispatched / suppressed by the kill-switch / SMTP-not-configured / send-failed). Written exactly once per `(sessionId, kind)` per process lifetime — subsequent observations within the same process are silently dedup'd in memory and do not write a second audit row. |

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

## Knobs

- `OPS_ALERT_EMAIL` (preferred) / `ADMIN_EMAIL` (fallback) — recipient.
- `MIRROR_DRIFT_ALERTS_DISABLED=1` — kill-switch (alert dispatch suppressed,
  audit row still recorded). Use only while a known-loud upstream bug is
  being fixed.

## Notes

- The alert helper dedupes per `(sessionId, kind)` within one process — a
  chatty viewer loop on a single drifted session pages on-call once, not
  once per request. A persistent re-occurrence after a process restart
  re-pages, by design.
- If SMTP is unconfigured the dispatch is a no-op; the
  `publication_state_mirror_drift_alert_dispatched` audit row will record
  `dispatched: false` with `reason: "SMTP not configured"`.
