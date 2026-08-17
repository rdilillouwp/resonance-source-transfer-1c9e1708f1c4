-- Task #751: Data-integrity emergency
-- 1. Atomic verification IDs, 2. has_user_input column for ghost watchdog,
-- 3. Backfill stuck "completed" sessions missing standardOutput,
-- 4. CHECK constraint enforcing baseline-on-complete invariant.

-- 1. Add has_user_input column (replaces audit-log scanning in ghost watchdog).
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS has_user_input BOOLEAN NOT NULL DEFAULT FALSE;

-- Backfill from existing audit_logs (one-time).
UPDATE sessions s
SET has_user_input = TRUE
WHERE has_user_input = FALSE
  AND EXISTS (
    SELECT 1 FROM audit_logs al
    WHERE al.session_id = s.id
      AND al.action = 'session_input'
  );

-- 2. Verification ID backfill (one-time; new inserts assign atomically in code).
CREATE INDEX IF NOT EXISTS sessions_verification_id_idx
  ON sessions (verification_id) WHERE verification_id IS NOT NULL;

-- Backfill ALL null verification IDs (not just completed) so every existing
-- row has an atomic verifiable handle. Going forward, createSession assigns
-- the ID inside the insert, so this UPDATE is one-time only.
UPDATE sessions
SET verification_id = md5('verify:' || id::text || ':' || created_at::text)
WHERE verification_id IS NULL;

-- 3. Backfill stuck completed sessions missing baseline (raw_missing_formatted_present).
-- Flip to "degraded" with explicit reason so the comparison panel does not silently disappear.
UPDATE sessions
SET status = 'degraded',
    final_status = COALESCE(NULLIF(final_status, ''), 'degraded'),
    output_status = COALESCE(NULLIF(output_status, ''), 'degraded'),
    failure_reason = 'baseline_missing_post_hoc',
    updated_at = NOW()
WHERE status IN ('completed', 'completed_with_errors')
  AND (standard_output IS NULL OR length(standard_output) = 0)
  AND COALESCE(final_status, '') NOT IN ('hardlocked');

-- 4. CHECK constraint: completed sessions must have a baseline OR be hardlocked.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sessions_completed_requires_standard_output'
  ) THEN
    ALTER TABLE sessions
      ADD CONSTRAINT sessions_completed_requires_standard_output
      CHECK (
        status NOT IN ('completed', 'completed_with_errors')
        OR standard_output IS NOT NULL
        OR final_status = 'hardlocked'
      ) NOT VALID;
    -- Validate after insert; NOT VALID prevents lock churn on existing rows
    -- (already cleaned up by step 3 above).
    ALTER TABLE sessions VALIDATE CONSTRAINT sessions_completed_requires_standard_output;
  END IF;
END$$;
