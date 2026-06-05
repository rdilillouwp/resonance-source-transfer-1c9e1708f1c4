-- Migration 0071: Fix production column name typo has_expandable_bed_view → has_expandable_deep_view
-- Uses a DO block with IF EXISTS guard so this migration is idempotent on databases that
-- either already have the correct name (dev) or still carry the typo (production).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'sessions'
      AND column_name = 'has_expandable_bed_view'
  ) THEN
    ALTER TABLE sessions RENAME COLUMN has_expandable_bed_view TO has_expandable_deep_view;
    RAISE NOTICE 'Renamed has_expandable_bed_view → has_expandable_deep_view on sessions table.';
  ELSE
    RAISE NOTICE 'Column has_expandable_bed_view not found — already correct or migration already applied. Skipping rename.';
  END IF;
END $$;
