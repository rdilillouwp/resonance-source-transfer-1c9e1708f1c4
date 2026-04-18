-- Promoted from server/migrations/add-semantic-verification-columns.sql as
-- part of consolidating migration directories (task #763). Original file
-- lived outside the canonical migrations/ directory and was applied
-- manually. Functionally a no-op: the same columns are added in
-- migrations/0014_semantic_verification_and_completion_constraint.sql,
-- so the IF NOT EXISTS guards make this idempotent on every environment.
ALTER TABLE phase_executions ADD COLUMN IF NOT EXISTS coherence_score REAL;
ALTER TABLE phase_executions ADD COLUMN IF NOT EXISTS semantic_verdict TEXT;
