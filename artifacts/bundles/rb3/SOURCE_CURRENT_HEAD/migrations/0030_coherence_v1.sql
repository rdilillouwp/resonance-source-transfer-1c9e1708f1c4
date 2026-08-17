-- Task #933: Master coherence contract — persisted reason enums.
--
-- Adds two narrow text columns alongside the existing publication_state /
-- publication_reason_code / r6_outcome_reason / synth_validation_state set.
-- The new columns are nullable (set only when the matching publication state
-- applies), and the contract-version stamp lives in adaptive_intelligence
-- so the 30-day backfill can be idempotent without an extra column.

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS advisory_reason TEXT,
  ADD COLUMN IF NOT EXISTS withhold_reason TEXT;

-- Indexes to support operator dashboards filtering by outcome bucket.
-- (publication_state is owned by the drizzle baseline schema and indexed
-- there; we only add reason-column indexes here.)
CREATE INDEX IF NOT EXISTS idx_sessions_withhold_reason
  ON sessions (withhold_reason)
  WHERE withhold_reason IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sessions_advisory_reason
  ON sessions (advisory_reason)
  WHERE advisory_reason IS NOT NULL;
