-- Patent validation suite immutability registry (task #850).
-- Records the canonical sha256 hash of every (suite_id, version) pair
-- that has ever been loaded so that mutations to a shipped version are
-- detected across process restarts (durable enforcement of hard rule 3).

CREATE TABLE IF NOT EXISTS validation_suite_hashes (
  id SERIAL PRIMARY KEY,
  suite_id TEXT NOT NULL,
  suite_version TEXT NOT NULL,
  suite_hash TEXT NOT NULL,
  first_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT validation_suite_hashes_id_version_unique UNIQUE (suite_id, suite_version)
);
