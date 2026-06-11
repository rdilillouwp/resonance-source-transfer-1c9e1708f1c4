-- Migration 0080: post_deploy_benchmark_runs table
-- Stores results of the 15-fixture smoke test that fires automatically after
-- every successful production deployment. Tagged by commit SHA for
-- idempotency — re-deploying the same commit does not re-run the benchmark.

CREATE TABLE IF NOT EXISTS "post_deploy_benchmark_runs" (
  "id" serial PRIMARY KEY NOT NULL,
  "commit_sha" text NOT NULL,
  "triggered_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "completed_at" timestamp,
  "status" text DEFAULT 'running' NOT NULL,
  "target_url" text NOT NULL,
  "total_fixtures" integer DEFAULT 0 NOT NULL,
  "passed_fixtures" integer DEFAULT 0 NOT NULL,
  "failed_fixtures" integer DEFAULT 0 NOT NULL,
  "certification_rate" numeric(5, 2),
  "fixture_results" jsonb,
  "error_message" text,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_post_deploy_benchmark_runs_commit_sha"
  ON "post_deploy_benchmark_runs" ("commit_sha");

CREATE INDEX IF NOT EXISTS "idx_post_deploy_benchmark_runs_status"
  ON "post_deploy_benchmark_runs" ("status");

CREATE INDEX IF NOT EXISTS "idx_post_deploy_benchmark_runs_triggered_at"
  ON "post_deploy_benchmark_runs" ("triggered_at" DESC);
