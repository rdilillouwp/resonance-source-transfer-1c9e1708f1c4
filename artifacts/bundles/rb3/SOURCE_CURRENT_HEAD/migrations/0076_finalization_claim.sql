-- BUG-006: DB-backed finalization claim columns.
-- Two nullable columns are added to the sessions table so finalization can be
-- atomically claimed by a single writer. An atomic UPDATE … WHERE
-- finalization_claimed_at IS NULL guarantees at-most-once finalization even
-- under concurrent phase-controller invocations.
--
-- finalization_claimed_at  — timestamp set when a writer claims the right to
--                            finalize this session. NULL = unclaimed.
-- finalization_claimed_by  — identifier of the process/context that claimed
--                            (e.g., "phase-controller:advanceSession" or
--                            "watchdog:stale-claim-recovery"). NULL = unclaimed.
--
-- Both columns are nullable so existing rows keep working with no backfill.

ALTER TABLE "sessions"
  ADD COLUMN IF NOT EXISTS "finalization_claimed_at" timestamp;--> statement-breakpoint
ALTER TABLE "sessions"
  ADD COLUMN IF NOT EXISTS "finalization_claimed_by" text;
