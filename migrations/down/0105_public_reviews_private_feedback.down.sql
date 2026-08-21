-- Operator-only rollback for migration 0105. This removes moderation metadata
-- and must only be run after the application version that requires it is gone.
--
-- psql "$DATABASE_URL" -f migrations/down/0105_public_reviews_private_feedback.down.sql

BEGIN;

DROP INDEX IF EXISTS idx_feedback_publication_status_created_at;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_publication_status_allowed;
ALTER TABLE feedback DROP COLUMN IF EXISTS moderated_at;
ALTER TABLE feedback DROP COLUMN IF EXISTS publication_status;

COMMIT;