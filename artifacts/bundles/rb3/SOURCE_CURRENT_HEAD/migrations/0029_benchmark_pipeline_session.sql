-- Task #923: Link benchmark_results rows to the pipeline session that
-- produced their pipeline_output, so admin benchmark dashboards can
-- bucket and filter results by canonical delivery tier (Task #911).
--
-- The runner already creates a real session for each pipeline pass
-- (server/lib/benchmark/runner.ts createSession). Storing that session
-- id on the result row is the only persistent change we need —
-- delivery tier itself is derived on read via deriveSessionDeliveryTier
-- so the canonical assessor remains the single source of truth.

ALTER TABLE benchmark_results
  ADD COLUMN IF NOT EXISTS pipeline_session_id integer REFERENCES sessions(id);

CREATE INDEX IF NOT EXISTS benchmark_results_pipeline_session_id_idx
  ON benchmark_results (pipeline_session_id)
  WHERE pipeline_session_id IS NOT NULL;
