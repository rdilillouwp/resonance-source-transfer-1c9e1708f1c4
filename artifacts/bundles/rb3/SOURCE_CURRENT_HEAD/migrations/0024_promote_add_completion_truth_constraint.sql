-- Promoted from server/migrations/add-completion-truth-constraint.sql as part
-- of consolidating migration directories (task #763). Original file lived
-- outside the canonical migrations/ directory and was applied manually.
-- Functionally a no-op: the same constraint is also created in
-- migrations/0014_semantic_verification_and_completion_constraint.sql,
-- so the IF NOT EXISTS guard makes this idempotent on every environment.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_completed_has_output'
  ) THEN
    ALTER TABLE sessions ADD CONSTRAINT chk_completed_has_output
      CHECK (status != 'completed' OR (synthesized_output IS NOT NULL AND LENGTH(TRIM(synthesized_output)) > 0));
  END IF;
END $$;
