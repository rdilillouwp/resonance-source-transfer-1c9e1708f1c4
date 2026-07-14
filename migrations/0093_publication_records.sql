-- Task #2392: Durable publication record.
-- Replaces the in-memory Map in server/lib/runtime/publication.ts.
--
-- UNIQUENESS GUARANTEES:
--   1. pub_records_session_version_unique  — one row per (session_id, publication_version).
--      Prevents duplicate version numbers when a corrected publication is issued.
--   2. pub_records_one_active_per_session  — partial unique index on session_id
--      WHERE is_active = TRUE.  Prevents two simultaneous active publications for
--      the same session; deactivate the current row first before inserting a new version.
--
-- RETENTION: ON DELETE CASCADE from sessions(id) so publication rows are cleaned up
-- automatically when the parent session row is deleted.

CREATE TABLE IF NOT EXISTS publication_records (
  id                     SERIAL    PRIMARY KEY,
  session_id             INTEGER   NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  publication_id         TEXT      NOT NULL,
  selected_artifact_id   TEXT,
  internal_body_hash     TEXT,
  rendered_body          TEXT      NOT NULL,
  rendered_body_hash     TEXT,
  publication_transforms JSONB,
  publication_state      TEXT,
  published_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  publication_version    INTEGER   NOT NULL DEFAULT 1,
  is_active              BOOLEAN   NOT NULL DEFAULT TRUE,
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pub_records_session_version_unique
    UNIQUE (session_id, publication_version)
);

CREATE UNIQUE INDEX IF NOT EXISTS pub_records_one_active_per_session
  ON publication_records(session_id)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_publication_records_session_id
  ON publication_records(session_id);
