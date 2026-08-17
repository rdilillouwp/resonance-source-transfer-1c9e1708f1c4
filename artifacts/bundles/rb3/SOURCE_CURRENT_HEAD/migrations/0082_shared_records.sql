-- Migration 0080: Shareable certified records
-- Adds shared_records table and org-level share gate column.

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS allow_share_certified_records boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS shared_records (
  id serial PRIMARY KEY,
  record_id text NOT NULL UNIQUE,
  session_id integer NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  publication_state text NOT NULL,
  certification_timestamp timestamp NOT NULL,
  hmac text NOT NULL,
  canonical_payload jsonb NOT NULL,
  proof_root_hash text,
  verification_url text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_shared_records_session_id ON shared_records(session_id);
CREATE INDEX IF NOT EXISTS idx_shared_records_record_id ON shared_records(record_id);
