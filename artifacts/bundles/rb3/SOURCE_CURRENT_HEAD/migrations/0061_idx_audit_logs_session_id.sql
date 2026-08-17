-- Add index on audit_logs.session_id for session detail and recovery queries.
--
-- NOTE: CREATE INDEX CONCURRENTLY cannot be used here because the Drizzle
-- migrator (drizzle-orm/node-postgres/migrator) wraps every migration in a
-- PostgreSQL transaction block, and PostgreSQL forbids CONCURRENTLY inside a
-- transaction. On a large production table, run the zero-downtime equivalent
-- via scripts/create-indexes-concurrently.ts (outside any transaction).
CREATE INDEX IF NOT EXISTS idx_audit_logs_session_id ON audit_logs(session_id);
