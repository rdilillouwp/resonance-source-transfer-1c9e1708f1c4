-- Task #2409: Billing model fields for billing_mode, 30-day pass, and overage consent.
-- Uses ADD COLUMN IF NOT EXISTS so production does not crash-loop.
-- billing_mode is added WITHOUT a default so existing rows remain NULL until the
-- targeted backfill below runs.  A DEFAULT 'subscription' would incorrectly mark ALL
-- legacy orgs as active subscribers, bypassing the payment-evidence backfill check.

ALTER TABLE organizations ADD COLUMN IF NOT EXISTS billing_mode text;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS paypal_order_id text;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS pass_expires_at timestamp;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS current_period_end timestamp;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS auto_overage_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS approved_vault_token text;

-- Targeted backfill: only orgs with a PayPal subscription ID AND a confirmed plan slug
-- are treated as active subscribers.  Orgs with no payment evidence stay NULL.
UPDATE organizations
SET billing_mode = 'subscription'
WHERE paypal_subscription_id IS NOT NULL
  AND subscription_plan_slug IS NOT NULL
  AND billing_mode IS NULL;
