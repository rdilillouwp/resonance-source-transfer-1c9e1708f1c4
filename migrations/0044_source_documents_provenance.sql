-- Task #1325C — Attachment Storage & Provenance Layer
-- Adds provenance metadata columns to source_documents table.
-- All new columns are nullable or have defaults for backward compatibility.
-- No existing columns are removed or modified.

ALTER TABLE "source_documents"
  ADD COLUMN IF NOT EXISTS "provenance_hash" text,
  ADD COLUMN IF NOT EXISTS "extraction_method" text,
  ADD COLUMN IF NOT EXISTS "original_char_count" integer,
  ADD COLUMN IF NOT EXISTS "stored_char_count" integer,
  ADD COLUMN IF NOT EXISTS "byte_range_start" integer,
  ADD COLUMN IF NOT EXISTS "byte_range_end" integer,
  ADD COLUMN IF NOT EXISTS "chunk_count" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "ingestion_status" text NOT NULL DEFAULT 'pending';
