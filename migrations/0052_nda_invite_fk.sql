-- Task #1527: Add foreign key from invite_codes.nda_version_id to nda_versions.id.
-- This enforces referential integrity for the NDA legal audit chain.
ALTER TABLE "invite_codes"
  ADD CONSTRAINT "invite_codes_nda_version_id_fk"
    FOREIGN KEY ("nda_version_id") REFERENCES "nda_versions"("id")
    ON DELETE SET NULL;
