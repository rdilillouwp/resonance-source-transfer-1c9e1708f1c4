-- Org 1307 Credit Repair — Task #2404
-- Applied: 2026-07-17
--
-- Context:
--   Two v1 parse runs (IDs 1948, 1949) submitted by org 1307 failed at DG
--   budget preflight due to Defect 1 (V1 budget impossibility). Each run
--   reserved credits on creation (credits_ledger rows 2658, 2659: -2.00 and
--   -6.00). Because of Defect 2 (credit leak), finalizeParseRun was called
--   with status="succeeded" even though both sessions failed with no
--   deliverable, so the credit reservations were permanently consumed and
--   monthly_credits_used was never corrected.
--
-- Before state (verified):
--   org 1307 monthly_credits_used = 24
--   credits_ledger rows 2658 (-2.00, reservation) and 2659 (-6.00, reservation)
--   exist and must NOT be deleted (ledger is append-only)
--
-- This script inserts two compensating "repair" entries and decrements
-- monthly_credits_used by 8 in a single atomic transaction.
--
-- After state (verified in-session):
--   org 1307 monthly_credits_used = 16
--   credits_ledger rows 2660 (+2.00, repair) and 2661 (+6.00, repair) inserted
--   total repair_credits_inserted = 8.00
--
-- Status: ALREADY APPLIED in-session on 2026-07-17. This file is committed
-- for audit trail and reproducibility only. Do NOT re-apply on production.

BEGIN;

INSERT INTO credits_ledger (org_id, amount, type, description)
VALUES
  (1307, 2.00, 'repair', 'Task-2404 repair: released credits for failed parse run 1948'),
  (1307, 6.00, 'repair', 'Task-2404 repair: released credits for failed parse run 1949');

UPDATE organizations
SET monthly_credits_used = GREATEST(0, monthly_credits_used - 8)
WHERE id = 1307;

-- Verification query (run after COMMIT to confirm):
-- SELECT
--   o.id AS org_id,
--   o.monthly_credits_used,          -- expected: 16
--   (SELECT COALESCE(SUM(amount), 0) FROM credits_ledger WHERE org_id = 1307 AND type = 'repair') AS repair_credits_inserted  -- expected: 8.00
-- FROM organizations o WHERE o.id = 1307;

COMMIT;
