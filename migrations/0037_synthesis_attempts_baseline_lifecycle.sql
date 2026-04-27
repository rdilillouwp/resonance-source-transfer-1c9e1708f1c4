-- Task #1103 — Synthesis attempts lease + baseline lifecycle.
--
-- WHY THIS EXISTS:
--   Production run #93 hung on Step 7/7 synthesis after logging
--   `[SYNTHESIS] Step 1/5: Primary synthesis...` with no SUCCESS/FAILED
--   follow-up. The legacy heartbeat (`updated_at` + 60s synthesis_heartbeat
--   audit logs) kept the ghost watchdog away even when the underlying
--   provider call was wedged. In parallel, the baseline run failed silently
--   and surfaced as "Baseline unavailable — temporary error, please retry."
--   with no manual recourse.
--
-- THIS MIGRATION:
--   1. Adds `synthesis_attempts` — a per-rung lease table that the
--      watchdog reaps when the heartbeat goes silent for longer than the
--      rung's expected timeout + grace.
--   2. Adds explicit baseline lifecycle columns to `sessions` so the UI
--      can distinguish (running | retrying | failed-with-retry-available
--      | succeeded) instead of inferring from a stale text error string.
--
-- BACKFILL:
--   No backfill needed. Existing rows leave the new baseline columns
--   NULL/false/0 and the synthesizer is the only writer of synthesis_attempts.
--   Legacy in-flight sessions on rollout day pre-date the new lease and will
--   continue to use the legacy heartbeat-only path until they finalize.

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS baseline_status TEXT,
  ADD COLUMN IF NOT EXISTS baseline_retry_available BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS baseline_retry_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS baseline_last_error TEXT,
  ADD COLUMN IF NOT EXISTS baseline_last_attempt_at TIMESTAMP;

CREATE TABLE IF NOT EXISTS synthesis_attempts (
  id SERIAL PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  attempt_id TEXT NOT NULL,
  -- "primary" | "primary_retry" | "reduced" | "fallback" | "failsafe"
  ladder_step TEXT NOT NULL,
  expected_timeout_ms INTEGER NOT NULL,
  -- "running" | "succeeded" | "failed" | "stalled" | "aborted"
  status TEXT NOT NULL DEFAULT 'running',
  provider_call_id TEXT,
  abort_reason TEXT,
  started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_heartbeat_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMP
);

CREATE INDEX IF NOT EXISTS synthesis_attempts_session_status_idx
  ON synthesis_attempts (session_id, status);
CREATE INDEX IF NOT EXISTS synthesis_attempts_heartbeat_idx
  ON synthesis_attempts (last_heartbeat_at);
CREATE INDEX IF NOT EXISTS synthesis_attempts_attempt_id_idx
  ON synthesis_attempts (attempt_id);
