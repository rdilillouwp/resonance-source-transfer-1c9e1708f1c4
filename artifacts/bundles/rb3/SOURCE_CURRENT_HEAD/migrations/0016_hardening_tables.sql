CREATE TABLE IF NOT EXISTS "run_hardening_logs" (
  "id" serial PRIMARY KEY,
  "session_id" integer REFERENCES "sessions"("id"),
  "passed" boolean NOT NULL,
  "primary_failure_code" text,
  "secondary_codes" text[] NOT NULL DEFAULT '{}',
  "severity_score" integer NOT NULL DEFAULT 1,
  "exact_failure_trigger" text,
  "affected_output_segment" text,
  "scenario_signature" text,
  "ades_attempts" integer NOT NULL DEFAULT 0,
  "hard_fail_cap" boolean NOT NULL DEFAULT false,
  "correction_rules_applied" text[] NOT NULL DEFAULT '{}',
  "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "hardening_memory_entries" (
  "id" serial PRIMARY KEY,
  "failure_code" text NOT NULL,
  "scenario_signature" text NOT NULL,
  "normalized_input_text" text,
  "recurrence_count" integer NOT NULL DEFAULT 1,
  "severity_average" real NOT NULL DEFAULT 1,
  "corrective_rule" text,
  "rule_activated" boolean NOT NULL DEFAULT false,
  "rule_activated_at" timestamp,
  "last_seen_session_id" integer REFERENCES "sessions"("id"),
  "success_reinforcements" integer NOT NULL DEFAULT 0,
  "drift_warning" text,
  "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);
