-- Task #1026: Runtime Attribution Audit (diagnostic-only).
--
-- One row per finalized session. Writes are gated by the
-- RUNTIME_ATTRIBUTION_ENABLED env flag; the table may simply be empty
-- when the flag is off. Observation-only — nothing in this row may
-- influence Governor routing, retries, validation, cache behavior,
-- publication gating, or output assembly.

CREATE TABLE IF NOT EXISTS runtime_attribution_records (
  id SERIAL PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  governor_tier TEXT NOT NULL,
  tier_evidence JSONB NOT NULL,
  justified_high BOOLEAN,
  justified_high_rationale TEXT,
  per_phase JSONB NOT NULL,
  cache_stats JSONB NOT NULL,
  total_duration_ms INTEGER NOT NULL,
  total_lock_wait_ms INTEGER NOT NULL DEFAULT 0,
  total_retries INTEGER NOT NULL DEFAULT 0,
  total_continuations INTEGER NOT NULL DEFAULT 0,
  total_validator_failures INTEGER NOT NULL DEFAULT 0,
  schema_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS runtime_attribution_session_idx
  ON runtime_attribution_records (session_id);
CREATE INDEX IF NOT EXISTS runtime_attribution_created_at_idx
  ON runtime_attribution_records (created_at);
