-- Task #766: Public shareable verify URLs.
-- Adds per-session isPublic flag and an account-wide default that controls it.

ALTER TABLE "sessions"
  ADD COLUMN IF NOT EXISTS "is_public" boolean NOT NULL DEFAULT true;

ALTER TABLE "sessions"
  ADD COLUMN IF NOT EXISTS "public_show_prompt" boolean NOT NULL DEFAULT true;

ALTER TABLE "accounts"
  ADD COLUMN IF NOT EXISTS "default_session_public" boolean NOT NULL DEFAULT true;
