-- Migration 0085: CI Feedback Log
-- Phase C Validation Platform: stores structured failure entries from CI benchmark runs.
-- Used by ci-feedback.ts (fail-soft: app starts fine if table is absent, but writes will no-op).

CREATE TABLE IF NOT EXISTS ci_feedback_log (
  entry_id                    TEXT        NOT NULL,
  run_id                      TEXT        NOT NULL,
  run_completed_at            TIMESTAMPTZ NOT NULL,
  trigger                     TEXT        NOT NULL,
  changed_subsystems          JSONB       NOT NULL DEFAULT '[]',
  fixture_id                  TEXT        NOT NULL,
  fixture_title               TEXT        NOT NULL,
  failure_mechanism           TEXT        NOT NULL,
  perturbation_id             TEXT        NOT NULL DEFAULT 'base',
  failure_category            TEXT        NOT NULL,
  governance_failure_type     TEXT,
  expected_publication_state  TEXT        NOT NULL,
  observed_publication_state  TEXT,
  expected_intent             TEXT        NOT NULL,
  evidence_strength_level     TEXT,
  regression_fingerprint_hash TEXT,
  is_recurring                BOOLEAN     NOT NULL DEFAULT FALSE,
  covers_claim_relevant_failure BOOLEAN   NOT NULL DEFAULT FALSE,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT ci_feedback_log_pkey PRIMARY KEY (entry_id)
);

CREATE INDEX IF NOT EXISTS ci_feedback_log_run_id_idx
  ON ci_feedback_log (run_id);

CREATE INDEX IF NOT EXISTS ci_feedback_log_mechanism_idx
  ON ci_feedback_log (failure_mechanism);

CREATE INDEX IF NOT EXISTS ci_feedback_log_fingerprint_idx
  ON ci_feedback_log (regression_fingerprint_hash)
  WHERE regression_fingerprint_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS ci_feedback_log_created_at_idx
  ON ci_feedback_log (created_at DESC);
