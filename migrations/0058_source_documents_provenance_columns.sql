-- Task #1686 — Production source_documents schema drift fix.
-- Adds columns introduced in Task #1325C/D that exist in the ORM/dev schema
-- but were never migrated to production. Without these columns the Drizzle
-- SELECT in getSourceDocumentBySession fails with PG error 42703 (undefined
-- column), which propagated as HTTP 500 on GET /api/admin/sessions/:id/content.
--
-- All columns are nullable or carry safe defaults so this migration is
-- non-destructive and zero-downtime on existing rows.

ALTER TABLE source_documents
  ADD COLUMN IF NOT EXISTS provenance_hash text,
  ADD COLUMN IF NOT EXISTS extraction_method text,
  ADD COLUMN IF NOT EXISTS original_char_count integer,
  ADD COLUMN IF NOT EXISTS stored_char_count integer,
  ADD COLUMN IF NOT EXISTS byte_range_start integer,
  ADD COLUMN IF NOT EXISTS byte_range_end integer,
  ADD COLUMN IF NOT EXISTS chunk_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ingestion_status text NOT NULL DEFAULT 'pending';
