-- Task #966: Falsifiability Tracking & Accuracy Ledger.
--
-- Stores structured falsifiability statements emitted by an artifact at
-- finalization time. A background worker resolves PENDING rows once their
-- evaluation_due_at has passed; rows where the timeframe was unparseable
-- (evaluation_due_at IS NULL) are resolved INCONCLUSIVE after a configurable
-- grace window. Honest by construction: vague / non-observable / unparseable
-- statements are rejected upstream and never stored.
--
-- Idempotency: at most one row per (run_id, statement_hash). Re-runs of the
-- same session never create duplicates because statement_hash is a stable
-- digest of (condition_text || timeframe_text || expected_impact_text).

CREATE TABLE IF NOT EXISTS falsifiability_records (
  id                    serial PRIMARY KEY,
  run_id                integer NOT NULL REFERENCES sessions(id),
  verify_id             text,
  condition_text        text NOT NULL,
  timeframe_text        text NOT NULL,
  expected_impact_text  text NOT NULL,
  created_at            timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  evaluation_due_at     timestamp,
  status                text NOT NULL DEFAULT 'PENDING',
  evaluated_at          timestamp,
  evaluation_notes      text,
  statement_hash        text NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS falsifiability_records_run_statement_unique
  ON falsifiability_records (run_id, statement_hash);

CREATE INDEX IF NOT EXISTS falsifiability_records_status_due_idx
  ON falsifiability_records (status, evaluation_due_at);
