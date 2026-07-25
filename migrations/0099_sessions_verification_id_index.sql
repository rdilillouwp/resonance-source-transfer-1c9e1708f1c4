CREATE UNIQUE INDEX IF NOT EXISTS sessions_verification_id_unique ON sessions (verification_id) WHERE verification_id IS NOT NULL;
