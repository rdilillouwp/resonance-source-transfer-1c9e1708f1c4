-- Task #1527: DB-level immutability for nda_versions core content fields once acceptances exist.
-- Once any acceptance record references a version, the content_text, content_hash, and
-- version_number fields are evidentiary and must not be modified.
-- Trigger uses DROP IF EXISTS + CREATE for idempotency (CREATE OR REPLACE TRIGGER
-- is only available in PG14+; DROP/CREATE is safe and universally compatible).

CREATE OR REPLACE FUNCTION nda_version_content_immutable()
RETURNS TRIGGER AS $$
DECLARE
  acceptance_count INTEGER;
BEGIN
  -- Only enforce if a core content field is being changed
  IF NEW.content_text IS DISTINCT FROM OLD.content_text OR
     NEW.content_hash IS DISTINCT FROM OLD.content_hash OR
     NEW.version_number IS DISTINCT FROM OLD.version_number THEN
    SELECT COUNT(*) INTO acceptance_count
    FROM "nda_acceptance_events"
    WHERE "nda_version_id" = OLD.id;
    IF acceptance_count > 0 THEN
      RAISE EXCEPTION 'nda_versions core content fields are immutable once acceptance records exist (% acceptance(s) found for version id=%)', acceptance_count, OLD.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS nda_version_content_no_mutate ON "nda_versions";
CREATE TRIGGER nda_version_content_no_mutate
  BEFORE UPDATE ON "nda_versions"
  FOR EACH ROW EXECUTE FUNCTION nda_version_content_immutable();
