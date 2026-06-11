-- Task #1926: Grounded Certified State & Web Search Grounding
--
-- Adds web_evidence_snapshot column to sessions table. Populated when
-- a session is promoted from certified → grounded_certified via the
-- web grounding layer (WEB_GROUNDING_ENABLED feature flag).
--
-- Shape of each item in the JSONB array:
--   { url: string, title: string, snippet: string, retrievedAt: string }
--
-- NULL for non-grounded sessions. When non-null, publication_state will
-- be "grounded_certified".

ALTER TABLE "sessions"
  ADD COLUMN IF NOT EXISTS "web_evidence_snapshot" jsonb;
