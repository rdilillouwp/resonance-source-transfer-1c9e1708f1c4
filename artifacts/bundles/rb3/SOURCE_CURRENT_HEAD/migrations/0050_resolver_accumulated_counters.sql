-- Task #1519: Resolver counter persistence
-- Single-row accumulator table for all-time resolver telemetry totals.
-- Loaded on startup as the historical baseline; flushed every 5 minutes
-- and on graceful shutdown so counters survive server restarts.

CREATE TABLE IF NOT EXISTS "resolver_accumulated_counters" (
  "id" integer PRIMARY KEY DEFAULT 1,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "counters" jsonb NOT NULL
);
