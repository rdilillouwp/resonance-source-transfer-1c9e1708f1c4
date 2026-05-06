-- Task #1325D — Deterministic Chunking & Ingestion Audit Logs
-- Adds event_category column to audit_logs for structured ingestion event routing.
-- NULL on all pre-1325D rows (additive, backward-compatible).

ALTER TABLE "audit_logs"
  ADD COLUMN IF NOT EXISTS "event_category" text;
