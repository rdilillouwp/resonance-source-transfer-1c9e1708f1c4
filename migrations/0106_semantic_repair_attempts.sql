-- Immutable semantic-repair receipts.  phase_executions remains the original
-- generation checkpoint; repair content is append-only and plan/generation scoped.
CREATE TABLE IF NOT EXISTS semantic_repair_attempts (
  id SERIAL PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL,
  plan_revision INTEGER NOT NULL,
  route_execution_generation INTEGER NOT NULL,
  phase_id TEXT NOT NULL,
  phase_execution_id INTEGER NOT NULL REFERENCES phase_executions(id) ON DELETE RESTRICT,
  repair_attempt_id TEXT NOT NULL,
  original_phase_output_hash TEXT NOT NULL,
  repair_content TEXT NOT NULL,
  repair_output_hash TEXT NOT NULL,
  repair_proof JSONB NOT NULL,
  validator JSONB NOT NULL,
  provenance JSONB NOT NULL,
  safe_metadata JSONB NOT NULL,
  recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT semantic_repair_attempts_original_hash_shape
    CHECK (original_phase_output_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT semantic_repair_attempts_repair_hash_shape
    CHECK (repair_output_hash ~ '^[0-9a-f]{64}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS semantic_repair_attempts_scope_attempt_unique
  ON semantic_repair_attempts (
    session_id, plan_id, plan_revision, route_execution_generation,
    phase_id, repair_attempt_id
  );

CREATE INDEX IF NOT EXISTS idx_semantic_repair_attempts_scope
  ON semantic_repair_attempts (
    session_id, plan_id, plan_revision, route_execution_generation, phase_id
  );

-- Exactly one accepted repair may bind an original checkpoint within a sealed
-- plan/generation scope. This makes restart reuse deterministic.
CREATE UNIQUE INDEX IF NOT EXISTS semantic_repair_attempts_canonical_original_unique
  ON semantic_repair_attempts (
    session_id, plan_id, plan_revision, route_execution_generation,
    phase_id, original_phase_output_hash
  );

-- Repair receipts are evidence records. The application never updates or
-- deletes them, and this trigger prevents an administrative or future-runtime
-- shortcut from silently changing the accepted candidate after it is sealed.
CREATE OR REPLACE FUNCTION semantic_repair_attempts_immutable()
RETURNS TRIGGER AS $$
BEGIN
  -- During the FK cascade the parent is already absent. This is more reliable
  -- than trigger-depth heuristics (which vary with FK execution order), and
  -- keeps normal session lifecycle cleanup working while rejecting direct
  -- evidence deletion.
  IF TG_OP = 'DELETE' AND NOT EXISTS (
    SELECT 1 FROM sessions WHERE id = OLD.session_id
  ) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'semantic_repair_attempts rows are immutable evidentiary records and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS semantic_repair_attempts_no_update ON semantic_repair_attempts;
CREATE TRIGGER semantic_repair_attempts_no_update
  BEFORE UPDATE ON semantic_repair_attempts
  FOR EACH ROW EXECUTE FUNCTION semantic_repair_attempts_immutable();

DROP TRIGGER IF EXISTS semantic_repair_attempts_no_delete ON semantic_repair_attempts;
CREATE TRIGGER semantic_repair_attempts_no_delete
  BEFORE DELETE ON semantic_repair_attempts
  FOR EACH ROW EXECUTE FUNCTION semantic_repair_attempts_immutable();