-- Task #2468: Replay-safe PayPal capture.
-- Adds the paypal_capture_attempts table for durable, idempotent overage capture tracking.
-- Each row represents one logical charge attempt. The idempotency_key is a sha256 hash of
-- (orgId:chargeRef:amountCents) — same charge always produces the same key so PayPal
-- deduplicates and our retry worker never double-charges.

CREATE TABLE IF NOT EXISTS paypal_capture_attempts (
  id serial PRIMARY KEY,
  org_id integer NOT NULL,
  charge_ref text NOT NULL,
  paypal_order_id text,
  paypal_capture_id text,
  idempotency_key text NOT NULL,
  amount_cents integer NOT NULL,
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'pending',
  attempt_count integer NOT NULL DEFAULT 0,
  next_retry_at timestamp,
  last_error_class text,
  provider_response_id text,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS paypal_capture_attempts_idempotency_key_unique
  ON paypal_capture_attempts(idempotency_key);

CREATE INDEX IF NOT EXISTS idx_paypal_capture_attempts_org_id
  ON paypal_capture_attempts(org_id);

CREATE INDEX IF NOT EXISTS idx_paypal_capture_attempts_status_retry
  ON paypal_capture_attempts(status, next_retry_at)
  WHERE status = 'failed_retryable';
