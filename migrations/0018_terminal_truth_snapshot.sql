-- Task #650: Terminal Truth Contract Repair
-- Adds immutable terminal truth snapshot storage to sessions table.

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS terminal_truth_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS snapshot_status text;

-- Index for analytics queries: terminal class + benchmark eligibility
CREATE INDEX CONCURRENTLY IF NOT EXISTS sessions_terminal_class_idx
  ON sessions ((terminal_truth_snapshot->>'terminalClass'))
  WHERE terminal_truth_snapshot IS NOT NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS sessions_benchmark_eligible_idx
  ON sessions ((terminal_truth_snapshot->>'benchmarkEligible'))
  WHERE terminal_truth_snapshot IS NOT NULL AND (terminal_truth_snapshot->>'benchmarkEligible') = 'true';

-- Index for admin correction chain traversal
CREATE INDEX CONCURRENTLY IF NOT EXISTS sessions_snapshot_status_idx
  ON sessions (snapshot_status)
  WHERE snapshot_status IS NOT NULL;

-- Backfill existing completed sessions: mark them as pre-contract (no snapshot)
-- Sessions with no snapshot_status are implicitly "pre_contract" — no backfill needed.
-- New sessions will be marked "pending" before delivery, "created" after snapshot persistence.
