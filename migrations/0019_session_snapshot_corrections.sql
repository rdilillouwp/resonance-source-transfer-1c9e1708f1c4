-- Task #650: Admin snapshot correction history
-- Creates versioned correction chain for terminal truth snapshots.
-- Every superseded snapshot version is preserved here; sessions.terminal_truth_snapshot
-- always holds the current active version.

CREATE TABLE IF NOT EXISTS session_snapshot_corrections (
  id serial PRIMARY KEY,
  session_id integer NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  snapshot_data jsonb NOT NULL,
  correction_reason text NOT NULL,
  corrected_by text NOT NULL,
  corrected_at bigint NOT NULL,
  chain_depth integer NOT NULL DEFAULT 0,
  original_snapshot_id text,
  superseded boolean NOT NULL DEFAULT true,
  created_at timestamp NOT NULL DEFAULT now()
);

-- Index for efficient session correction history lookups
CREATE INDEX IF NOT EXISTS session_snapshot_corrections_session_id_idx
  ON session_snapshot_corrections (session_id);

-- Index for time-ordered correction queries
CREATE INDEX IF NOT EXISTS session_snapshot_corrections_corrected_at_idx
  ON session_snapshot_corrections (corrected_at DESC);
