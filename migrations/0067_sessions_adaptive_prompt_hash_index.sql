-- NONTRANSACTIONAL
-- Bug 2: Add functional index on adaptive_intelligence->>'promptHash'.
-- The findRecentSessionByPromptHashForUser query extracts this JSONB key inline
-- which causes a full per-user session scan. This functional index makes the
-- dedup lookup O(log n) for users with many sessions within the dedup window.
--
-- Uses CREATE INDEX CONCURRENTLY to avoid locking writes on the sessions table
-- during index build on a live database. The NONTRANSACTIONAL marker above
-- causes scripts/migrate.ts to execute this statement via a raw client connection
-- outside of any transaction block (CONCURRENTLY cannot run inside a transaction).
--
-- IF NOT EXISTS ensures idempotency on re-application.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_sessions_adaptive_prompt_hash
  ON sessions ((adaptive_intelligence ->> 'promptHash'));
