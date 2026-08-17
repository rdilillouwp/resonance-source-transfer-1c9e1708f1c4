-- BUG-016 schema drift remediation — FK cascade retry (Task #1879).
--
-- Migration 0066_session_fk_cascade.sql was recorded in the Drizzle journal
-- but the ON DELETE CASCADE constraints were not applied to the live DB (all
-- 7 affected FKs still show confdeltype='a' / NO ACTION in pg_constraint).
--
-- Root cause: the original migration's DROP CONSTRAINT + ADD CONSTRAINT sequence
-- was applied during a schema state where constraint existence couldn't be
-- guaranteed, causing silent partial failure. This retry uses IF EXISTS on
-- every DROP so the statement is safe to re-run regardless of current state.
--
-- Each block:
--   1. Drop the existing NO ACTION FK (IF EXISTS — idempotent).
--   2. Re-add with ON DELETE CASCADE.
--
-- Safe to run on envs where 0066 worked correctly: the DROP removes the
-- CASCADE FK, and the ADD re-creates it identically — net zero change.

ALTER TABLE "audit_logs"
  DROP CONSTRAINT IF EXISTS "audit_logs_session_id_sessions_id_fk";
ALTER TABLE "audit_logs"
  ADD CONSTRAINT "audit_logs_session_id_sessions_id_fk"
  FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id")
  ON DELETE CASCADE ON UPDATE no action;

ALTER TABLE "phase_executions"
  DROP CONSTRAINT IF EXISTS "phase_executions_session_id_sessions_id_fk";
ALTER TABLE "phase_executions"
  ADD CONSTRAINT "phase_executions_session_id_sessions_id_fk"
  FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id")
  ON DELETE CASCADE ON UPDATE no action;

ALTER TABLE "feedback"
  DROP CONSTRAINT IF EXISTS "feedback_session_id_sessions_id_fk";
ALTER TABLE "feedback"
  ADD CONSTRAINT "feedback_session_id_sessions_id_fk"
  FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id")
  ON DELETE CASCADE ON UPDATE no action;

ALTER TABLE "symbol_extractions"
  DROP CONSTRAINT IF EXISTS "symbol_extractions_session_id_sessions_id_fk";
ALTER TABLE "symbol_extractions"
  ADD CONSTRAINT "symbol_extractions_session_id_sessions_id_fk"
  FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id")
  ON DELETE CASCADE ON UPDATE no action;

ALTER TABLE "generated_assets"
  DROP CONSTRAINT IF EXISTS "generated_assets_session_id_sessions_id_fk";
ALTER TABLE "generated_assets"
  ADD CONSTRAINT "generated_assets_session_id_sessions_id_fk"
  FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id")
  ON DELETE CASCADE ON UPDATE no action;

ALTER TABLE "evidence_items"
  DROP CONSTRAINT IF EXISTS "evidence_items_session_id_sessions_id_fk";
ALTER TABLE "evidence_items"
  ADD CONSTRAINT "evidence_items_session_id_sessions_id_fk"
  FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id")
  ON DELETE CASCADE ON UPDATE no action;

ALTER TABLE "evidence_objects"
  DROP CONSTRAINT IF EXISTS "evidence_objects_session_id_sessions_id_fk";
ALTER TABLE "evidence_objects"
  ADD CONSTRAINT "evidence_objects_session_id_sessions_id_fk"
  FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id")
  ON DELETE CASCADE ON UPDATE no action;
