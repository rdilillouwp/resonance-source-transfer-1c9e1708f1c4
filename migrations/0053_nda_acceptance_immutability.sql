-- Task #1527: DB-level immutability enforcement for nda_acceptance_events.
-- Acceptance records are evidentiary artifacts and must be permanently immutable.
-- These triggers raise an exception on any attempt to UPDATE or DELETE a row.

CREATE OR REPLACE FUNCTION nda_acceptance_events_immutable()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'nda_acceptance_events rows are immutable evidentiary records and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER nda_acceptance_no_update
  BEFORE UPDATE ON "nda_acceptance_events"
  FOR EACH ROW EXECUTE FUNCTION nda_acceptance_events_immutable();

CREATE TRIGGER nda_acceptance_no_delete
  BEFORE DELETE ON "nda_acceptance_events"
  FOR EACH ROW EXECUTE FUNCTION nda_acceptance_events_immutable();
