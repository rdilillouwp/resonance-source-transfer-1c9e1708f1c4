ALTER TABLE "research_citations" ADD COLUMN IF NOT EXISTS "citation_status" text NOT NULL DEFAULT 'accepted';
