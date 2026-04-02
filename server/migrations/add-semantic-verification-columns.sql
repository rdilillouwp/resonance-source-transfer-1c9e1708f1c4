ALTER TABLE phase_executions ADD COLUMN IF NOT EXISTS coherence_score REAL;
ALTER TABLE phase_executions ADD COLUMN IF NOT EXISTS semantic_verdict TEXT;
