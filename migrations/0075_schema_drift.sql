-- BUG-016: Schema drift remediation.
-- The document_chunks table was defined in shared/schema.ts but never received
-- a migration file. It was applied manually in production, causing schema drift.
-- This migration creates the table idempotently so it is safe to run on
-- environments where it was already applied manually.

CREATE TABLE IF NOT EXISTS "document_chunks" (
  "id" serial PRIMARY KEY NOT NULL,
  "source_document_id" integer NOT NULL,
  "chunk_index" integer NOT NULL,
  "content" text NOT NULL,
  "char_count" integer NOT NULL,
  "byte_range_start" integer NOT NULL,
  "byte_range_end" integer NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "document_chunks"
    ADD CONSTRAINT "document_chunks_source_document_id_source_documents_id_fk"
    FOREIGN KEY ("source_document_id") REFERENCES "public"."source_documents"("id")
    ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "document_chunks_source_chunk_unique"
  ON "document_chunks" USING btree ("source_document_id", "chunk_index");
