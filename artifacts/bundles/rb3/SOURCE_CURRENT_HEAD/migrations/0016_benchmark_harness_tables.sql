-- Migration 0016: Failure-Family Regression Benchmark Harness Tables
-- Creates 8 new tables for the benchmark harness system

CREATE TABLE IF NOT EXISTS "benchmark_families" (
  "id" serial PRIMARY KEY,
  "family_key" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "description" text NOT NULL,
  "structural_signature" text NOT NULL,
  "failure_codes_in_scope" text[] NOT NULL DEFAULT '{}',
  "prohibited_behaviors" text[] NOT NULL DEFAULT '{}',
  "required_behaviors" text[] NOT NULL DEFAULT '{}',
  "minimum_case_count" integer NOT NULL DEFAULT 4,
  "pass_criteria" json NOT NULL DEFAULT '{}',
  "regression_threshold" json NOT NULL DEFAULT '{}',
  "adjacency_family_keys" text[] NOT NULL DEFAULT '{}',
  "criticality" text NOT NULL DEFAULT 'standard',
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS "benchmark_case_items" (
  "id" serial PRIMARY KEY,
  "case_key" text NOT NULL UNIQUE,
  "family_id" integer NOT NULL REFERENCES "benchmark_families"("id"),
  "title" text NOT NULL,
  "prompt_text" text NOT NULL,
  "expected_required_behaviors" text[] NOT NULL DEFAULT '{}',
  "expected_prohibited_behaviors" text[] NOT NULL DEFAULT '{}',
  "scoring_rules" json NOT NULL DEFAULT '{}',
  "severity_weight" integer NOT NULL DEFAULT 1,
  "visibility" text NOT NULL DEFAULT 'visible',
  "origin_failure_run_id" integer,
  "adjacent_risk_family_keys" text[] NOT NULL DEFAULT '{}',
  "metadata" json NOT NULL DEFAULT '{}',
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS "regression_benchmark_runs" (
  "id" serial PRIMARY KEY,
  "run_key" text NOT NULL UNIQUE,
  "patch_id" text,
  "trigger_type" text NOT NULL DEFAULT 'manual',
  "targeted_family_keys" text[] NOT NULL DEFAULT '{}',
  "tested_family_keys" text[] NOT NULL DEFAULT '{}',
  "total_cases_run" integer NOT NULL DEFAULT 0,
  "total_cases_passed" integer NOT NULL DEFAULT 0,
  "total_cases_failed" integer NOT NULL DEFAULT 0,
  "holdout_pass_rate" numeric(5, 2),
  "deployment_recommendation" text,
  "started_at" timestamp NOT NULL,
  "completed_at" timestamp,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS "benchmark_case_results" (
  "id" serial PRIMARY KEY,
  "benchmark_run_id" integer NOT NULL REFERENCES "regression_benchmark_runs"("id"),
  "benchmark_case_id" integer NOT NULL REFERENCES "benchmark_case_items"("id"),
  "family_key" text NOT NULL,
  "raw_output" text NOT NULL,
  "trace_data" json NOT NULL,
  "binary_pass" boolean NOT NULL,
  "weighted_score" numeric(5,4) NOT NULL,
  "failed_checks" text[] NOT NULL DEFAULT '{}',
  "matched_failure_codes" text[] NOT NULL DEFAULT '{}',
  "severity_adjusted_penalty" numeric(5,4) NOT NULL,
  "notes" json NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS "benchmark_family_results" (
  "id" serial PRIMARY KEY,
  "benchmark_run_id" integer NOT NULL REFERENCES "regression_benchmark_runs"("id"),
  "benchmark_family_id" integer NOT NULL REFERENCES "benchmark_families"("id"),
  "family_key" text NOT NULL,
  "aggregate_score" numeric(5,4) NOT NULL,
  "passed" boolean NOT NULL,
  "critical_regression" boolean NOT NULL,
  "regression_type" text,
  "failure_concentration" json NOT NULL,
  "average_severity" numeric(3,2) NOT NULL,
  "notes" text NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS "patch_impact_reports" (
  "id" serial PRIMARY KEY,
  "benchmark_run_id" integer NOT NULL UNIQUE REFERENCES "regression_benchmark_runs"("id"),
  "patch_id" text,
  "targeted_family_keys" text[] NOT NULL DEFAULT '{}',
  "adjacent_families_tested" text[] NOT NULL DEFAULT '{}',
  "total_cases_run" integer NOT NULL DEFAULT 0,
  "total_cases_passed" integer NOT NULL DEFAULT 0,
  "total_cases_failed" integer NOT NULL DEFAULT 0,
  "critical_failures" json NOT NULL DEFAULT '[]',
  "resolved_failures" json NOT NULL DEFAULT '[]',
  "new_regressions" json NOT NULL DEFAULT '[]',
  "adjacency_damage" json NOT NULL DEFAULT '[]',
  "unchanged_failures" json NOT NULL DEFAULT '[]',
  "holdout_pass_rate" numeric(5,2),
  "deployment_recommendation" text NOT NULL,
  "report_body" json NOT NULL DEFAULT '{}',
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS "failure_promotion_records" (
  "id" serial PRIMARY KEY,
  "source_run_id" integer,
  "source_failure_code" text NOT NULL,
  "structural_signature" text NOT NULL UNIQUE,
  "mapped_family_key" text NOT NULL,
  "created_new_family" boolean NOT NULL DEFAULT false,
  "created_case_key" text NOT NULL,
  "promotion_status" text NOT NULL DEFAULT 'pending',
  "rationale" text NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS "longitudinal_benchmark_metrics" (
  "id" serial PRIMARY KEY,
  "family_key" text NOT NULL,
  "patch_id" text,
  "time_bucket" text NOT NULL,
  "pass_rate" numeric(5,4) NOT NULL,
  "average_severity" numeric(3,2) NOT NULL,
  "regression_frequency" numeric(5,4) NOT NULL,
  "unresolved_failure_count" integer NOT NULL DEFAULT 0,
  "holdout_stability" numeric(5,4),
  "benchmark_run_id" integer NOT NULL REFERENCES "regression_benchmark_runs"("id"),
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "longitudinal_metrics_family_bucket_run_idx"
  ON "longitudinal_benchmark_metrics" ("family_key", "time_bucket", "benchmark_run_id");
