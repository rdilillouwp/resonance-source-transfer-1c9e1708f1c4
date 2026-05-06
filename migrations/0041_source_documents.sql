-- Task #1311: source_documents table for server-side document attachment.
-- Stores extracted text from uploaded files (PDF, text) separately from
-- the typed prompt so the 10k client-side truncation limit is bypassed.
-- The documentId is passed to /api/public/run and the text is prepended
-- to enrichedInput as a structured context block on the server.
CREATE TABLE IF NOT EXISTS "source_documents" (
  "id" serial PRIMARY KEY,
  "user_session_id" integer REFERENCES "user_sessions"("id"),
  "session_id" integer REFERENCES "sessions"("id"),
  "filename" text NOT NULL,
  "mime_type" text NOT NULL DEFAULT 'application/pdf',
  "extracted_text" text NOT NULL,
  "char_count" integer NOT NULL,
  "uploaded_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
