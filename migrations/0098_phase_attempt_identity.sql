-- Task #2439: Phase C — Phase attempt identity columns.
-- Adds nullable identity columns to phase_executions. The existing unique constraint
-- on (session_id, phase_id) is preserved — it ensures at most one canonical row per phase.
-- These columns record which attempt produced this canonical result, and whether a
-- prior attempt was superseded.
--
-- All columns are nullable for backward compatibility with existing rows.

ALTER TABLE phase_executions
  ADD COLUMN IF NOT EXISTS phase_attempt_id text,
  ADD COLUMN IF NOT EXISTS execution_run_id text,
  ADD COLUMN IF NOT EXISTS attempt_ordinal integer,
  ADD COLUMN IF NOT EXISTS superseded_by_attempt_id text,
  ADD COLUMN IF NOT EXISTS terminal_attempt_status text;
