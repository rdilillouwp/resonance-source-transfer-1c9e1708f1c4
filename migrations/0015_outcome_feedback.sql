CREATE TABLE IF NOT EXISTS "outcome_feedback" (
  "id" serial PRIMARY KEY,
  "session_id" integer NOT NULL REFERENCES "sessions"("id"),
  "account_id" integer REFERENCES "accounts"("id"),
  "invite_code_id" integer REFERENCES "invite_codes"("id"),
  "rating" text NOT NULL,
  "note" text,
  "feedback_delay_days" integer NOT NULL DEFAULT 7,
  "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "outcome_feedback_session_idx" ON "outcome_feedback" ("session_id");

ALTER TABLE "outcome_feedback" ADD CONSTRAINT "chk_outcome_rating"
  CHECK ("rating" IN ('spot_on', 'partially_right', 'missed_the_mark', 'too_early'));
