-- Task #2029: Authentication and Recovery Takeover Issues
--
-- Adds sensitive_op_challenge and sensitive_op_challenge_expires to the
-- accounts table. These columns hold a short-lived email OTP challenge
-- token used as a step-up re-auth gate for credential-escalation
-- operations (set-password, initial 2FA enrollment) performed from an
-- already-authenticated session on OAuth/no-TOTP accounts.
--
-- The token is generated server-side, emailed to the account holder,
-- and consumed atomically (UPDATE...WHERE...RETURNING) — so a stolen
-- session cannot set a password or enroll 2FA without out-of-band
-- email access.

ALTER TABLE "accounts"
  ADD COLUMN IF NOT EXISTS "sensitive_op_challenge" text,
  ADD COLUMN IF NOT EXISTS "sensitive_op_challenge_expires" timestamp;
