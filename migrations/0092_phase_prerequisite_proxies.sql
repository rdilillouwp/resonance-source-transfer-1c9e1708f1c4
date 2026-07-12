-- Task #2359: Idempotent prerequisite proxy table.
-- Each row records a single phase_skipped_pre_governor proxy emitted during
-- a hard-restart reroute.  The UNIQUE constraint on
-- (session_id, action, route_execution_generation, prerequisite_phase_id)
-- makes the storage write idempotent: ON CONFLICT DO NOTHING means a
-- duplicate emit (from a retry or a second reroute at the same generation)
-- is silently discarded instead of causing a double-write.
--
-- executionCredit / coverageCredit / certificationCredit are always FALSE for
-- proxies: the original phase never completed verified work so no trust
-- signals should propagate from this event.

CREATE TABLE IF NOT EXISTS phase_prerequisite_proxies (
  id                        SERIAL PRIMARY KEY,
  session_id                INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  action                    TEXT    NOT NULL DEFAULT 'phase_skipped_pre_governor',
  route_execution_generation INTEGER NOT NULL,
  prerequisite_phase_id     TEXT    NOT NULL,
  substitute_phase          TEXT,
  execution_credit          BOOLEAN NOT NULL DEFAULT FALSE,
  coverage_credit           BOOLEAN NOT NULL DEFAULT FALSE,
  certification_credit      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at                TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT phase_proxy_unique_per_generation
    UNIQUE (session_id, action, route_execution_generation, prerequisite_phase_id)
);

CREATE INDEX IF NOT EXISTS idx_phase_prerequisite_proxies_session
  ON phase_prerequisite_proxies(session_id);
