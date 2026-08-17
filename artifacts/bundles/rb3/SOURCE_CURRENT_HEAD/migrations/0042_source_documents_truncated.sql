-- Task #1311 (rev2): add was_truncated flag to source_documents.
-- Tracks whether the extracted text was capped server-side before storage
-- so the upload response and admin UI can surface truncation status.
ALTER TABLE "source_documents" ADD COLUMN IF NOT EXISTS "was_truncated" boolean NOT NULL DEFAULT false;
