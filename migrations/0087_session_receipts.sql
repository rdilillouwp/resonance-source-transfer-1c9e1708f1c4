-- Migration 0087: Per-session locked receipt (Task #2226)
-- Adds session_receipts: exactly one immutable row per session, written once at
-- finalization. UNIQUE(session_id) + ON CONFLICT DO NOTHING enforces write-once;
-- there is no UPDATE path anywhere in the codebase. Nullable columns hold the
-- real runtime signal or NULL (never a fabricated default) when the session did
-- not produce that signal. No raw prompts, model output, PII, or secrets.

CREATE TABLE IF NOT EXISTS session_receipts (
  id serial PRIMARY KEY,
  session_id integer NOT NULL UNIQUE REFERENCES sessions(id) ON DELETE CASCADE,
  publication_state text,
  terminal_class text,
  delivery_state text,
  confidence_tier text,
  coherence_score real,
  confidence_posture text,
  confidence_changed_outcome boolean,
  withhold_reason_code text,
  actual_model text,
  actual_provider text,
  model_provider_source text,
  was_truncated boolean,
  document_reachable_ratio real,
  chunking_failed boolean,
  recovered boolean NOT NULL DEFAULT false,
  recovered_by text,
  proof_root_hash text,
  proof_version integer,
  detail jsonb NOT NULL,
  created_at timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_session_receipts_session_id ON session_receipts(session_id);
