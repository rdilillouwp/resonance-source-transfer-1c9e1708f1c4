-- Task #1730 (Item 1): promptHash duplicate-submission dedup guard.
-- Partial index covering only terminal sessions so the index stays narrow
-- and scans remain fast even as the sessions table grows.
-- The promptHash is stored in adaptive_intelligence JSONB as 'promptHash'.
-- Uses explicit pg_indexes existence check (instead of CREATE INDEX IF NOT EXISTS)
-- to safely handle re-application on databases where the index was previously
-- created outside of the Drizzle migration tracker.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
    AND indexname = 'idx_sessions_prompt_hash_user'
  ) THEN
    CREATE INDEX idx_sessions_prompt_hash_user
      ON sessions (
        user_session_id,
        ((adaptive_intelligence ->> 'promptHash'))
      )
      WHERE status IN (
        'completed',
        'completed_with_errors',
        'hardlocked',
        'hardlocked_reviewable',
        'knowledge_gap',
        'failed'
      );
  END IF;
END $$;
