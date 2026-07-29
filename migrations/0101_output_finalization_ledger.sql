-- Task #2666: Output finalization ledger.
-- Captures the pre-gate synthesis body SHA-256, advisory recovery flag,
-- chosen source, final public body SHA-256, terminal status, and publication
-- state for every finalized session. Enables benchmark collection to verify
-- that the body collected from the public-response endpoint matches the
-- canonical body RESONANCE persisted at finalization time.
ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS output_finalization_ledger JSONB DEFAULT NULL;
