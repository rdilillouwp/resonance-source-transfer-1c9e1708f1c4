-- Migration 0096: Corrective null-out for billing_mode rows incorrectly defaulted by 0094.
--
-- Migration 0094 used DEFAULT 'subscription' on the ADD COLUMN statement, which caused
-- Postgres to populate ALL existing rows with billing_mode = 'subscription' before the
-- targeted backfill ran.  As a result, orgs with no PayPal subscription evidence were
-- incorrectly marked as active subscribers.
--
-- This migration nulls out billing_mode for any org that lacks verified payment evidence
-- (no paypal_subscription_id or no subscription_plan_slug).  It does NOT touch orgs that
-- have both fields set — those are legitimate active subscribers whose billing_mode was
-- correctly set to 'subscription' by the targeted backfill in 0094.
--
-- Safe to re-run: WHERE conditions are specific enough that a second run is a no-op.

UPDATE organizations
SET billing_mode = NULL
WHERE billing_mode = 'subscription'
  AND (
    paypal_subscription_id IS NULL
    OR subscription_plan_slug IS NULL
  );
