-- Migration 0095: Add pass_price column to subscription_plans for configurable 30-day pass pricing
ALTER TABLE subscription_plans
  ADD COLUMN IF NOT EXISTS pass_price numeric(10,2);
