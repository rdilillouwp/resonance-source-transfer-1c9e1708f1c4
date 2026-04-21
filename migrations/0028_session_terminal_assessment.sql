-- Task #924: Persisted canonical TerminalAssessment for completed sessions.
--
-- Adds a jsonb column on `sessions` that stores the deterministic
-- TerminalAssessment object produced by shared/delivery-tier.ts. The hot
-- /status and /view endpoints read this column when present and only fall
-- back to on-the-fly derivation when it is NULL (legacy rows pre-dating
-- this migration, or in-flight runs that have not been backfilled yet).
--
-- A companion one-time backfill (scripts/backfill-terminal-assessment.ts)
-- runs from post-merge.sh after this migration applies and computes the
-- assessment for every completed historical session.

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS terminal_assessment jsonb;
