-- Task #1527: Invite-code NDA enforcement & acceptance audit system
-- Adds NDA tables (agreements, versions, acceptance events) and
-- extends invite_codes with NDA linkage and access-tier fields.

-- Top-level NDA agreement metadata.
CREATE TABLE IF NOT EXISTS "nda_agreements" (
  "id" serial PRIMARY KEY,
  "name" text NOT NULL,
  "description" text,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- Immutable versioned agreement text snapshots.
CREATE TABLE IF NOT EXISTS "nda_versions" (
  "id" serial PRIMARY KEY,
  "agreement_id" integer NOT NULL REFERENCES "nda_agreements"("id"),
  "version_number" integer NOT NULL DEFAULT 1,
  "content_text" text NOT NULL,
  "content_hash" text NOT NULL,
  "effective_date" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "is_revoked" boolean NOT NULL DEFAULT false,
  "revoked_at" timestamp,
  "revoked_reason" text,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- Immutable acceptance event log.
-- No row in this table may ever be updated or deleted.
CREATE TABLE IF NOT EXISTS "nda_acceptance_events" (
  "id" serial PRIMARY KEY,
  "acceptance_event_id" text NOT NULL UNIQUE,
  "nda_version_id" integer NOT NULL REFERENCES "nda_versions"("id"),
  "invite_code_id" integer NOT NULL REFERENCES "invite_codes"("id"),
  "user_session_id" integer REFERENCES "user_sessions"("id"),
  "session_id" integer REFERENCES "sessions"("id"),
  "agreement_hash" text NOT NULL,
  "snapshot_hash" text NOT NULL,
  "acceptance_hash" text NOT NULL,
  "integrity_hash" text NOT NULL,
  "ip_address" text,
  "user_agent" text,
  "accepted_at" timestamp NOT NULL,
  "confirmation_text" text,
  "access_tier_granted" text,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- Extend invite_codes with NDA enforcement fields.
ALTER TABLE "invite_codes"
  ADD COLUMN IF NOT EXISTS "nda_required" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "nda_version_id" integer,
  ADD COLUMN IF NOT EXISTS "nda_access_tier" text DEFAULT 'nda_demo',
  ADD COLUMN IF NOT EXISTS "nda_block_before_access" boolean NOT NULL DEFAULT true;
