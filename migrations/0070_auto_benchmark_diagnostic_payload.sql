-- Task #1823A Part 3 — Add diagnosticPayload JSONB column to auto_benchmark_cases.
--
-- This migration is written defensively because auto_benchmark_cases was
-- provisioned outside the numbered migration chain (via schema push). Two
-- scenarios are handled:
--
--   Fresh-apply (table does not exist):
--     CREATE TABLE IF NOT EXISTS creates the table with diagnostic_payload
--     already included. ALTER TABLE ADD COLUMN IF NOT EXISTS is a no-op.
--
--   Existing environment (table already exists):
--     CREATE TABLE IF NOT EXISTS is a no-op. ALTER TABLE ADD COLUMN IF NOT
--     EXISTS adds the new column. Existing data is unaffected (column nullable).

CREATE TABLE IF NOT EXISTS "auto_benchmark_cases" (
  "id" serial PRIMARY KEY NOT NULL,
  "session_id" integer NOT NULL,
  "input" text NOT NULL,
  "final_output" text NOT NULL,
  "terminal_class" text NOT NULL,
  "benchmark_eligible" boolean NOT NULL DEFAULT true,
  "snapshot" jsonb NOT NULL,
  "route_type" text,
  "diagnostic_payload" jsonb,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "auto_benchmark_cases_session_idx" ON "auto_benchmark_cases" ("session_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "auto_benchmark_cases_created_idx" ON "auto_benchmark_cases" ("created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "auto_benchmark_cases_terminal_class_idx" ON "auto_benchmark_cases" ("terminal_class");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "auto_benchmark_cases_route_type_idx" ON "auto_benchmark_cases" ("route_type");
--> statement-breakpoint
-- For existing environments where the table pre-dates this migration.
-- ADD COLUMN IF NOT EXISTS is a no-op when the column was just created above.
ALTER TABLE "auto_benchmark_cases"
  ADD COLUMN IF NOT EXISTS "diagnostic_payload" jsonb;
