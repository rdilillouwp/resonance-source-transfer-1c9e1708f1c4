-- Task #972 — Persist & expose admin "Explain It" outputs.
--
-- Replaces the ephemeral generation pattern from #93/#94. Each row captures
-- a single explanation snapshot for a (target_type, target_id) pair, hashed
-- against its underlying source data so repeated requests for the same
-- target can be served from cache instead of re-querying the LLM.

CREATE TABLE IF NOT EXISTS explanations (
  id                   serial PRIMARY KEY,
  target_type          text NOT NULL,
  target_id            text NOT NULL,
  body                 text,
  format               text NOT NULL DEFAULT 'text',
  visibility           text NOT NULL DEFAULT 'internal',
  status               text NOT NULL DEFAULT 'regenerating',
  source_hash          text NOT NULL,
  generated_at         timestamp,
  generated_by         text,
  model_fingerprint    text,
  error_message        text,
  created_at           timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS explanations_target_idx
  ON explanations (target_type, target_id);

-- Partial unique index — only one "active" (ready or regenerating) row per
-- (target_type, target_id, source_hash). Stale and failed rows can accumulate
-- for audit purposes without blocking re-claim.
CREATE UNIQUE INDEX IF NOT EXISTS explanations_active_unique
  ON explanations (target_type, target_id, source_hash)
  WHERE status IN ('ready', 'regenerating');
