-- Task #1638: DB-level CHECK constraint ensuring terminal sessions cannot have NULL publication_state.
--
-- WHY THIS EXISTS:
--   Code-level guards (COALESCE, IS NULL WHERE clauses, re-read idempotency checks) are
--   working, but they are not the last line of defense. This CHECK constraint makes it
--   structurally impossible for any future code path to commit a terminal session row with
--   publication_state IS NULL, regardless of what the application layer does.
--
-- TERMINAL STATUSES COVERED:
--   failed | completed | completed_with_errors | knowledge_gap | hardlocked | hardlocked_reviewable
--
-- NON-TERMINAL STATUSES EXCLUDED (may legally have NULL publication_state):
--   running | in_progress | finalizing | interrupted | queued | pending
--
-- DRIZZLE-OWNED COLUMN NOTE:
--   The `publication_state` column is owned by the Drizzle baseline schema (shared/schema.ts)
--   and materialised via `npm run db:push`. It is NOT created by any committed .sql file in
--   this migrations/ directory. The fresh-apply check in scripts/verify-migrations.ts applies
--   migrations to a bare temp database where this column does not yet exist, so the ALTER TABLE
--   is wrapped in a defensive DO-block that only runs when the column is physically present
--   (i.e. in dev and production after `db:push`). On the fresh-apply fixture it is a no-op.
--
-- PRE-CONDITION (production):
--   Run `npx tsx scripts/post-deploy-null-terminal-audit.ts` and confirm exit 0 before applying.
--   If the script exits non-zero, stop — do NOT apply this migration until all violations are
--   resolved. Task #1634 (POST-V2-SCANNER) must report PASS before applying to production.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'sessions'
      AND column_name = 'publication_state'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'sessions_terminal_publication_state_not_null'
        AND conrelid = 'sessions'::regclass
    ) THEN
      ALTER TABLE sessions
        ADD CONSTRAINT sessions_terminal_publication_state_not_null
        CHECK (
          status NOT IN (
            'failed', 'completed', 'completed_with_errors',
            'knowledge_gap', 'hardlocked', 'hardlocked_reviewable'
          )
          OR publication_state IS NOT NULL
        );
    END IF;
  END IF;
END
$$;
