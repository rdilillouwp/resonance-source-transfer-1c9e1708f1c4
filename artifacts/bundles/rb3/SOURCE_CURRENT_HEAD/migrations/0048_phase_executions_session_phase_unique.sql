-- Task #1470 — Promote inline boot migration to versioned SQL.
--
-- Originally applied as an inline boot-time migration in server/index.ts
-- (Task #1461 follow-up). The boot code deduplicated phase_executions by
-- (session_id, phase_id), nulled out audit_logs.phase_execution_id rows
-- pointing at duplicates, then created a unique index. This file performs
-- the same idempotent steps so fresh-apply environments converge to the
-- same schema, and the inline boot block can be removed.
--
-- Safe to re-run: NULL update + DELETE keep the most recently updated row
-- per (session_id, phase_id); CREATE UNIQUE INDEX uses IF NOT EXISTS.

UPDATE audit_logs SET phase_execution_id = NULL
WHERE phase_execution_id IS NOT NULL
  AND phase_execution_id NOT IN (
    SELECT DISTINCT ON (session_id, phase_id) id
    FROM phase_executions
    ORDER BY session_id, phase_id, updated_at DESC
  );
--> statement-breakpoint
DELETE FROM phase_executions
WHERE id NOT IN (
  SELECT DISTINCT ON (session_id, phase_id) id
  FROM phase_executions
  ORDER BY session_id, phase_id, updated_at DESC
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "phase_executions_session_phase_unique"
  ON "phase_executions" ("session_id", "phase_id");
