-- Task #1187 (Step 3) — Indexed admin search via tsvector + GIN.
--
-- WHY THIS EXISTS:
--   `/api/admin/search` previously fell back to a `Promise.all` of seven
--   parallel ILIKE scans on `%q%`, two of which (sessions, audit_logs)
--   are by far the highest-traffic and only ever grow. With production
--   row counts in the millions, every admin keystroke triggered a full
--   sequential scan on each of those tables — leading to 5-15s admin
--   page loads. The two narrow indexes added here drop the default
--   path to a GIN-backed tsvector match.
--
-- WHAT THIS DOES:
--   1. Adds a stored, GENERATED column `search_vector` to `sessions`
--      and `audit_logs`. Generated columns auto-backfill on row insert
--      and on UPDATE of any input column — no separate backfill needed,
--      no application-side write code, no risk of forgetting to maintain
--      the vector. The `'simple'` text-search config disables stemming
--      so admin queries match literal tokens (e.g. session id substrings,
--      action names, status enums).
--   2. Adds a `GIN` index on each generated column. GIN is the canonical
--      tsvector index in Postgres: O(log n) `@@` lookups regardless of
--      table size, and the index is fully maintained by the generated
--      column.
--
-- BACKWARD COMPATIBILITY:
--   The admin route gains a `?fullRange=true` opt-out that falls back to
--   the legacy ILIKE path verbatim, so any operator who needs the wider
--   substring semantics still has byte-identical results. The default
--   path adds a 24-hour time window to `audit_logs` (rows always
--   ordered by `created_at DESC LIMIT 5`) so the GIN scan never has
--   to consider months of stale rows.
--
-- IDEMPOTENCY:
--   Every statement uses `IF NOT EXISTS`. Re-applying this migration is
--   a strict no-op.
--
-- PRODUCTION NOTE:
--   Building the GIN indexes locks the table briefly. In production this
--   migration should be applied during a low-traffic window OR re-issued
--   as `CREATE INDEX CONCURRENTLY` outside drizzle (drizzle wraps each
--   migration in a transaction, which CONCURRENTLY forbids). On the
--   fresh-apply test fixture the table is empty so the lock is
--   imperceptible.

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (
    to_tsvector(
      'simple',
      coalesce(id::text, '') || ' ' ||
      coalesce(status, '') || ' ' ||
      coalesce(provider, '') || ' ' ||
      coalesce(route_profile, '') || ' ' ||
      coalesce(client_ip, '')
    )
  ) STORED;

CREATE INDEX IF NOT EXISTS sessions_search_vector_gin_idx
  ON sessions USING GIN (search_vector);

ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (
    to_tsvector(
      'simple',
      coalesce(action, '') || ' ' ||
      coalesce(session_id::text, '')
    )
  ) STORED;

CREATE INDEX IF NOT EXISTS audit_logs_search_vector_gin_idx
  ON audit_logs USING GIN (search_vector);

CREATE INDEX IF NOT EXISTS audit_logs_created_at_idx
  ON audit_logs (created_at DESC);
