-- Task #1527: DB-level immutability enforcement for nda_acceptance_events.
-- Acceptance records are evidentiary artifacts and must be permanently immutable.
-- These triggers raise an exception on any attempt to UPDATE or DELETE a row.
-- Triggers use DROP IF EXISTS + CREATE for idempotency (CREATE OR REPLACE TRIGGER
-- is only available in PG14+; DROP/CREATE is safe and universally compatible).

CREATE OR REPLACE FUNCTION nda_acceptance_events_immutable()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'nda_acceptance_events rows are immutable evidentiary records and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS nda_acceptance_no_update ON "nda_acceptance_events";
CREATE TRIGGER nda_acceptance_no_update
  BEFORE UPDATE ON "nda_acceptance_events"
  FOR EACH ROW EXECUTE FUNCTION nda_acceptance_events_immutable();

DROP TRIGGER IF EXISTS nda_acceptance_no_delete ON "nda_acceptance_events";
CREATE TRIGGER nda_acceptance_no_delete
  BEFORE DELETE ON "nda_acceptance_events"
  FOR EACH ROW EXECUTE FUNCTION nda_acceptance_events_immutable();
