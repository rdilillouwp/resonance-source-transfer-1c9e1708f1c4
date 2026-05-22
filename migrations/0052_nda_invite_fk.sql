-- Task #1527: Add foreign key from invite_codes.nda_version_id to nda_versions.id.
-- This enforces referential integrity for the NDA legal audit chain.
-- Wrapped in a DO-block for idempotency: ADD CONSTRAINT fails with 42710 if the
-- constraint already exists (e.g. from a prior db:push or re-applied migration).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'invite_codes_nda_version_id_fk'
      AND conrelid = 'invite_codes'::regclass
  ) THEN
    ALTER TABLE "invite_codes"
      ADD CONSTRAINT "invite_codes_nda_version_id_fk"
        FOREIGN KEY ("nda_version_id") REFERENCES "nda_versions"("id")
        ON DELETE SET NULL;
  END IF;
END
$$;
