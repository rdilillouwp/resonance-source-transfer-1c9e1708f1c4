-- Patent Change Log table — admin panel for tracking code changes that may affect patent claims
-- Added as part of Patent Panel feature

CREATE TABLE IF NOT EXISTS "patent_change_logs" (
  "id" serial PRIMARY KEY NOT NULL,
  "logged_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "change_description" text NOT NULL,
  "system_components" text[] DEFAULT '{}'::text[] NOT NULL,
  "impact_level" text DEFAULT 'low' NOT NULL,
  "affected_claims" text,
  "notes" text,
  "logged_by" text DEFAULT 'admin' NOT NULL,
  "reviewed" boolean DEFAULT false NOT NULL,
  "reviewed_at" timestamp,
  "reviewed_by" text,
  "commit_ref" text
);
