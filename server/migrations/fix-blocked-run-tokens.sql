-- One-time migration: Fix TESTF1 (invite code id 26) and TESTF2 (invite code id 27)
-- whose tokens were consumed by BLOCKED_UNRECOVERABLE runs but never refunded.
-- Session ids: 55 (TESTF1) and 56 (TESTF2)

-- Reset has_run for affected user sessions
UPDATE user_sessions SET has_run = false WHERE id IN (55, 56) AND has_run = true;

-- Reset use_count for affected invite codes
UPDATE invite_codes SET use_count = 0 WHERE id IN (26, 27) AND use_count > 0;
