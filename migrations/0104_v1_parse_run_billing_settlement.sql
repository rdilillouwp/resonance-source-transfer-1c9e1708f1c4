-- P0 V1 parse-run billing settlement authority.
-- Reservations, reversals, and successful receipts are bound to one run. A
-- successful receipt is also bound to the exact active public answer.
-- CUTOVER: historical succeeded runs keep a NULL request fingerprint and are
-- intentionally fail-closed on public reads. This migration never fabricates
-- an exact fingerprint, reservation binding, or publication receipt for them.

ALTER TABLE parse_runs
  ADD COLUMN IF NOT EXISTS request_fingerprint_sha256 TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS dispatch_claimed_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS billing_reconcile_checked_at TIMESTAMP;

ALTER TABLE credits_ledger
  ADD COLUMN IF NOT EXISTS reverses_ledger_id INTEGER;

ALTER TABLE user_sessions
  ADD COLUMN IF NOT EXISTS active_run_claim_id TEXT;

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS public_run_claim_id TEXT;

CREATE TABLE IF NOT EXISTS public_run_debits (
  claim_id TEXT PRIMARY KEY,
  user_session_id INTEGER NOT NULL REFERENCES user_sessions(id),
  source TEXT NOT NULL,
  account_id INTEGER REFERENCES accounts(id),
  invite_code_id INTEGER REFERENCES invite_codes(id),
  amount INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'reserved',
  session_id INTEGER,
  comparison_group_id TEXT,
  expected_session_count INTEGER,
  binding_complete BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  claimed_at TIMESTAMP,
  refunded_at TIMESTAMP,
  refund_reason TEXT,
  CONSTRAINT public_run_debits_amount_positive CHECK (amount > 0),
  CONSTRAINT public_run_debits_status_allowed CHECK (status IN ('reserved', 'claimed', 'refunded')),
  CONSTRAINT public_run_debits_expected_count_positive CHECK (expected_session_count IS NULL OR expected_session_count > 0),
  CONSTRAINT public_run_debits_claimed_expected_count CHECK (status <> 'claimed' OR expected_session_count IS NOT NULL),
  CONSTRAINT public_run_debits_source_binding CHECK (
    (source = 'account' AND account_id IS NOT NULL AND invite_code_id IS NULL)
    OR (source = 'invite' AND invite_code_id IS NOT NULL AND account_id IS NULL)
  ),
  CONSTRAINT public_run_debits_binding_shape CHECK (
    (binding_complete = FALSE AND session_id IS NULL AND comparison_group_id IS NULL)
    OR (
      binding_complete = TRUE
      AND expected_session_count IS NOT NULL
      AND (
        (session_id IS NOT NULL AND comparison_group_id IS NULL AND expected_session_count = 1)
        OR (session_id IS NULL AND comparison_group_id IS NOT NULL AND expected_session_count > 1)
      )
    )
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS public_run_debits_session_unique
  ON public_run_debits(session_id) WHERE session_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS public_run_debits_comparison_group_unique
  ON public_run_debits(comparison_group_id) WHERE comparison_group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_public_run_debits_user_session
  ON public_run_debits(user_session_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sessions_public_run_claim_id_fkey'
      AND conrelid = 'sessions'::regclass
  ) THEN
    ALTER TABLE sessions
      ADD CONSTRAINT sessions_public_run_claim_id_fkey
      FOREIGN KEY (public_run_claim_id) REFERENCES public_run_debits(claim_id)
      NOT VALID;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_sessions_public_run_claim_id
  ON sessions(public_run_claim_id)
  WHERE public_run_claim_id IS NOT NULL;

ALTER TABLE sessions
  VALIDATE CONSTRAINT sessions_public_run_claim_id_fkey;

ALTER TABLE billing_events
  ADD COLUMN IF NOT EXISTS settlement_version TEXT NOT NULL DEFAULT 'legacy-v1',
  ADD COLUMN IF NOT EXISTS publication_id TEXT,
  ADD COLUMN IF NOT EXISTS publication_body_sha256 TEXT,
  ADD COLUMN IF NOT EXISTS request_fingerprint_sha256 TEXT,
  ADD COLUMN IF NOT EXISTS reservation_ledger_id INTEGER;

ALTER TABLE billing_events
  ALTER COLUMN settlement_version SET DEFAULT 'v1-exact-0104';

-- The legacy opt-in lacks a verified vault setup/usage-pattern consent receipt.
-- Disable it for this release; retain the token only for controlled operator
-- forensics/migration and never return it from public APIs.
UPDATE organizations
SET auto_overage_enabled = FALSE
WHERE auto_overage_enabled = TRUE;

-- Never hide historical corruption in a migration backfill.
DO $$
DECLARE
  orphan_count BIGINT;
  sample_ids TEXT;
BEGIN
  SELECT count(*), string_agg(id::text, ', ' ORDER BY id)
  INTO orphan_count, sample_ids
  FROM (
    SELECT cl.id
    FROM credits_ledger cl
    LEFT JOIN parse_runs pr ON pr.id = cl.parse_run_id
    WHERE cl.parse_run_id IS NOT NULL AND pr.id IS NULL
    ORDER BY cl.id
    LIMIT 20
  ) orphan;
  IF orphan_count > 0 THEN
    RAISE EXCEPTION
      '0104 blocked: credits_ledger has orphan parse_run_id rows (sample ledger ids: %)',
      sample_ids;
  END IF;
END
$$;

DO $$
DECLARE
  invalid_tiers TEXT;
  invalid_runs TEXT;
  invalid_orgs TEXT;
BEGIN
  SELECT string_agg(id::text, ', ' ORDER BY id) INTO invalid_tiers
  FROM (SELECT id FROM protocol_tiers WHERE credit_cost <= 0 ORDER BY id LIMIT 20) bad;
  SELECT string_agg(id::text, ', ' ORDER BY id) INTO invalid_runs
  FROM (SELECT id FROM parse_runs WHERE credits_cost <= 0 ORDER BY id LIMIT 20) bad;
  SELECT string_agg(id::text, ', ' ORDER BY id) INTO invalid_orgs
  FROM (SELECT id FROM organizations WHERE monthly_credits_used < 0 ORDER BY id LIMIT 20) bad;
  IF invalid_tiers IS NOT NULL OR invalid_runs IS NOT NULL OR invalid_orgs IS NOT NULL THEN
    RAISE EXCEPTION
      '0104 blocked: invalid billing values tier_ids=[%], parse_run_ids=[%], org_ids=[%]',
      COALESCE(invalid_tiers, ''), COALESCE(invalid_runs, ''), COALESCE(invalid_orgs, '');
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'credits_ledger_parse_run_id_parse_runs_id_fk'
      AND conrelid = 'credits_ledger'::regclass
  ) THEN
    ALTER TABLE credits_ledger
      ADD CONSTRAINT credits_ledger_parse_run_id_parse_runs_id_fk
      FOREIGN KEY (parse_run_id) REFERENCES parse_runs(id) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'protocol_tiers_credit_cost_positive'
      AND conrelid = 'protocol_tiers'::regclass
  ) THEN
    ALTER TABLE protocol_tiers
      ADD CONSTRAINT protocol_tiers_credit_cost_positive CHECK (credit_cost > 0) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'parse_runs_credits_cost_positive'
      AND conrelid = 'parse_runs'::regclass
  ) THEN
    ALTER TABLE parse_runs
      ADD CONSTRAINT parse_runs_credits_cost_positive CHECK (credits_cost > 0) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'organizations_monthly_credits_used_nonnegative'
      AND conrelid = 'organizations'::regclass
  ) THEN
    ALTER TABLE organizations
      ADD CONSTRAINT organizations_monthly_credits_used_nonnegative
      CHECK (monthly_credits_used >= 0) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'credits_ledger_reverses_ledger_id_fk'
      AND conrelid = 'credits_ledger'::regclass
  ) THEN
    ALTER TABLE credits_ledger
      ADD CONSTRAINT credits_ledger_reverses_ledger_id_fk
      FOREIGN KEY (reverses_ledger_id) REFERENCES credits_ledger(id) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'billing_events_reservation_ledger_id_fk'
      AND conrelid = 'billing_events'::regclass
  ) THEN
    ALTER TABLE billing_events
      ADD CONSTRAINT billing_events_reservation_ledger_id_fk
      FOREIGN KEY (reservation_ledger_id) REFERENCES credits_ledger(id) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'organizations_auto_overage_disabled_0104'
      AND conrelid = 'organizations'::regclass
  ) THEN
    ALTER TABLE organizations
      ADD CONSTRAINT organizations_auto_overage_disabled_0104
      CHECK (auto_overage_enabled = FALSE) NOT VALID;
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS credits_ledger_parse_run_lifecycle_unique
  ON credits_ledger(parse_run_id, type)
  WHERE parse_run_id IS NOT NULL AND type IN ('reservation', 'reservation_reversal');

CREATE UNIQUE INDEX IF NOT EXISTS credits_ledger_reversal_target_unique
  ON credits_ledger(reverses_ledger_id)
  WHERE reverses_ledger_id IS NOT NULL;

-- Public-run quota refunds use one durable receipt per exact session. The
-- receipt and quota/token restoration commit in the same transaction.
CREATE UNIQUE INDEX IF NOT EXISTS audit_logs_session_credit_refund_unique
  ON audit_logs(session_id)
  WHERE session_id IS NOT NULL AND action = 'session_credit_refund_committed';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'parse_runs_request_fingerprint_shape'
      AND conrelid = 'parse_runs'::regclass
  ) THEN
    ALTER TABLE parse_runs
      ADD CONSTRAINT parse_runs_request_fingerprint_shape CHECK (
        request_fingerprint_sha256 IS NULL
        OR request_fingerprint_sha256 ~ '^v1:[0-9a-f]{64}$'
      ) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'credits_ledger_v1_reversal_binding'
      AND conrelid = 'credits_ledger'::regclass
  ) THEN
    ALTER TABLE credits_ledger
      ADD CONSTRAINT credits_ledger_v1_reversal_binding CHECK (
        (type = 'reservation_reversal' AND parse_run_id IS NOT NULL AND reverses_ledger_id IS NOT NULL)
        OR (type <> 'reservation_reversal' AND reverses_ledger_id IS NULL)
      ) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'billing_events_v1_exact_settlement'
      AND conrelid = 'billing_events'::regclass
  ) THEN
    ALTER TABLE billing_events
      ADD CONSTRAINT billing_events_v1_exact_settlement CHECK (
        settlement_version = 'legacy-v1'
        OR (
          settlement_version = 'v1-exact-0104'
          AND publication_id IS NOT NULL
          AND length(btrim(publication_id)) > 0
          AND publication_body_sha256 IS NOT NULL
          AND publication_body_sha256 ~ '^[0-9a-f]{64}$'
          AND request_fingerprint_sha256 IS NOT NULL
          AND request_fingerprint_sha256 ~ '^v1:[0-9a-f]{64}$'
          AND reservation_ledger_id IS NOT NULL
        )
      ) NOT VALID;
  END IF;
END
$$;

ALTER TABLE credits_ledger VALIDATE CONSTRAINT credits_ledger_parse_run_id_parse_runs_id_fk;
ALTER TABLE credits_ledger VALIDATE CONSTRAINT credits_ledger_reverses_ledger_id_fk;
ALTER TABLE billing_events VALIDATE CONSTRAINT billing_events_reservation_ledger_id_fk;
ALTER TABLE parse_runs VALIDATE CONSTRAINT parse_runs_request_fingerprint_shape;
ALTER TABLE protocol_tiers VALIDATE CONSTRAINT protocol_tiers_credit_cost_positive;
ALTER TABLE parse_runs VALIDATE CONSTRAINT parse_runs_credits_cost_positive;
ALTER TABLE organizations VALIDATE CONSTRAINT organizations_monthly_credits_used_nonnegative;
ALTER TABLE organizations VALIDATE CONSTRAINT organizations_auto_overage_disabled_0104;
ALTER TABLE credits_ledger VALIDATE CONSTRAINT credits_ledger_v1_reversal_binding;
ALTER TABLE billing_events VALIDATE CONSTRAINT billing_events_v1_exact_settlement;
