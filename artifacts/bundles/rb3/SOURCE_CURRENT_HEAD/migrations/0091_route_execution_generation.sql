-- Task #2359: Add route_execution_generation column to sessions.
-- This INTEGER counter is incremented atomically (via a CAS UPDATE that also
-- persists the new value) each time the sequential governor loop performs a
-- hard-restart reroute.  It serves as the generation fence for phase-result
-- persistence: a phase whose captured generation does not match the current
-- column value is stale and its write is discarded.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS route_execution_generation INTEGER NOT NULL DEFAULT 0;
