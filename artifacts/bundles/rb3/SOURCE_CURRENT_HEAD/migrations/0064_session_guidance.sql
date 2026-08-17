CREATE TABLE IF NOT EXISTS "session_guidance" (
  "id" serial PRIMARY KEY NOT NULL,
  "session_id" integer NOT NULL REFERENCES "sessions"("id") ON DELETE CASCADE,
  "guidance_what_matters_most" text,
  "guidance_primary_tradeoff" text,
  "guidance_facts_vs_assumptions" jsonb,
  "guidance_what_would_change_this" jsonb,
  "guidance_if_you_do_nothing" text,
  "guidance_supports" text,
  "generated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "generation_error" text
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_session_guidance_session_id" ON "session_guidance"("session_id");
