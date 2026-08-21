-- Public reviews must be explicitly approved before they can be returned from
-- the unauthenticated Reviews API. Existing feedback stays pending, which is
-- deliberately fail-closed: no historical comment becomes public by migration.

ALTER TABLE feedback
  ADD COLUMN IF NOT EXISTS publication_status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS moderated_at TIMESTAMP;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'feedback_publication_status_allowed'
      AND conrelid = 'feedback'::regclass
  ) THEN
    ALTER TABLE feedback
      ADD CONSTRAINT feedback_publication_status_allowed
      CHECK (publication_status IN ('pending', 'published', 'hidden'));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_feedback_publication_status_created_at
  ON feedback(publication_status, created_at DESC);