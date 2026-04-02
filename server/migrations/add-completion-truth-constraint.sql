DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_completed_has_output'
  ) THEN
    ALTER TABLE sessions ADD CONSTRAINT chk_completed_has_output
      CHECK (status != 'completed' OR (synthesized_output IS NOT NULL AND LENGTH(TRIM(synthesized_output)) > 0));
  END IF;
END $$;
