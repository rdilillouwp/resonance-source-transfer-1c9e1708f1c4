-- Task #1325D addendum — unique index on document_chunks(source_document_id, chunk_index)
-- Prevents duplicate chunk rows on retries. ON CONFLICT DO NOTHING is safe
-- because the chunker is deterministic — same input always produces the same row.

CREATE UNIQUE INDEX IF NOT EXISTS "document_chunks_source_chunk_unique"
  ON "document_chunks" ("source_document_id", "chunk_index");
