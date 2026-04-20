-- Patent validation campaign mode (task #850).
-- Persist campaign summaries and per-prompt artifact bundles so the UI
-- can read campaign state from the DB rather than relying on an
-- in-memory registry or on-disk JSON files only.

CREATE TABLE IF NOT EXISTS validation_campaigns (
  id SERIAL PRIMARY KEY,
  campaign_id TEXT NOT NULL UNIQUE,
  suite_id TEXT NOT NULL,
  suite_version TEXT NOT NULL,
  suite_hash TEXT,
  status TEXT NOT NULL,
  patent_readiness_status TEXT NOT NULL,
  total_prompts INTEGER NOT NULL DEFAULT 0,
  completed_prompts INTEGER NOT NULL DEFAULT 0,
  infrastructure_failure BOOLEAN NOT NULL DEFAULT FALSE,
  summary JSON NOT NULL,
  started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS validation_campaigns_started_at_idx
  ON validation_campaigns (started_at DESC);

CREATE TABLE IF NOT EXISTS validation_artifacts (
  id SERIAL PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES validation_campaigns (campaign_id) ON DELETE CASCADE,
  prompt_id TEXT NOT NULL,
  session_id INTEGER,
  classification TEXT NOT NULL,
  failure_category TEXT NOT NULL,
  cause_taxonomy TEXT,
  isolation_marker TEXT NOT NULL,
  artifact JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT validation_artifacts_campaign_prompt_unique UNIQUE (campaign_id, prompt_id)
);

CREATE INDEX IF NOT EXISTS validation_artifacts_campaign_idx
  ON validation_artifacts (campaign_id);
