-- Task #1717 — Add last_active_at to auth_sessions for idle-expiry tracking.
-- Sessions idle for more than 7 days are now rejected by getSessionAccountId
-- even if the absolute 30-day TTL has not yet expired. This column records
-- the last time a session was used for an authenticated request.
--
-- Safe for zero-downtime deployment: nullable with a NOW() default so all
-- existing rows start with a valid timestamp and are not immediately expired.

ALTER TABLE auth_sessions
  ADD COLUMN IF NOT EXISTS last_active_at timestamptz DEFAULT NOW();
