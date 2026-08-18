-- Durable phase-settlement authority.
--
-- This append-only ledger is deliberately separate from phase_executions,
-- whose historical (session_id, phase_id) upsert contract makes it a mutable
-- execution snapshot.  Every disposition is fenced by the exact plan revision
-- and route generation; one partial unique index identifies the canonical
-- attempt for each phase in that scope.
CREATE TABLE IF NOT EXISTS phase_dispositions (
  id SERIAL PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL,
  plan_revision INTEGER NOT NULL,
  route_execution_generation INTEGER NOT NULL,
  phase_id TEXT NOT NULL,
  phase_execution_id INTEGER REFERENCES phase_executions(id) ON DELETE SET NULL,
  attempt_id TEXT NOT NULL,
  attempt_ordinal INTEGER NOT NULL,
  disposition TEXT NOT NULL,
  is_canonical BOOLEAN NOT NULL DEFAULT TRUE,
  source TEXT NOT NULL,
  reason TEXT,
  details JSONB,
  recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  superseded_at TIMESTAMP,
  CONSTRAINT phase_dispositions_disposition_allowed CHECK (
    disposition IN (
      'passed', 'degraded', 'timed_out', 'failed', 'blocked',
      'skipped', 'inapplicable', 'cancelled'
    )
  ),
  CONSTRAINT phase_dispositions_attempt_ordinal_positive CHECK (attempt_ordinal > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS phase_dispositions_attempt_unique
  ON phase_dispositions (
    session_id, plan_id, plan_revision, route_execution_generation,
    phase_id, attempt_id
  );

CREATE UNIQUE INDEX IF NOT EXISTS phase_dispositions_canonical_phase_unique
  ON phase_dispositions (
    session_id, plan_id, plan_revision, route_execution_generation, phase_id
  )
  WHERE is_canonical = TRUE;

CREATE INDEX IF NOT EXISTS idx_phase_dispositions_settlement_scope
  ON phase_dispositions (
    session_id, plan_id, plan_revision, route_execution_generation
  );
