-- Task #650: Terminal Truth Contract Repair
-- Adds immutable terminal truth snapshot storage to sessions table.

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS terminal_truth_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS snapshot_status text;

-- Combined index for analytics queries: terminal class + benchmark eligibility (single composite index)
CREATE INDEX CONCURRENTLY IF NOT EXISTS sessions_terminal_class_benchmark_eligible_idx
  ON sessions ((terminal_truth_snapshot->>'terminalClass'), (terminal_truth_snapshot->>'benchmarkEligible'))
  WHERE terminal_truth_snapshot IS NOT NULL;

-- Index for admin correction chain traversal
CREATE INDEX CONCURRENTLY IF NOT EXISTS sessions_snapshot_status_idx
  ON sessions (snapshot_status)
  WHERE snapshot_status IS NOT NULL;

-- Policy: No retroactive snapshot reconstruction for pre-contract sessions.
-- Sessions without snapshot_status are implicitly "pre_contract".
-- New sessions will be marked "pending" before delivery, "created" after snapshot persistence.
-- snapshotStatus=NULL means the session predates Task #650 and has no canonical snapshot.
-- Consumers must gracefully handle sessions with no snapshot (no shadow read fallback allowed).
