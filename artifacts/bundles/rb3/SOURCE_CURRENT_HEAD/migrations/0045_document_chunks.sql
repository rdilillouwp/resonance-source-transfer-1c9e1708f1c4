-- Task #1325D — Deterministic Chunking & Ingestion Audit Logs
-- Creates the document_chunks table for storing deterministic text segments
-- produced from source_documents after extraction. Each chunk references its
-- parent document, carries its character range, and is queryable by source_document_id.
-- All new; no existing tables are modified.

CREATE TABLE IF NOT EXISTS "document_chunks" (
  "id" serial PRIMARY KEY,
  "source_document_id" integer NOT NULL REFERENCES "source_documents"("id"),
  "chunk_index" integer NOT NULL,
  "content" text NOT NULL,
  "char_count" integer NOT NULL,
  "byte_range_start" integer NOT NULL,
  "byte_range_end" integer NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
