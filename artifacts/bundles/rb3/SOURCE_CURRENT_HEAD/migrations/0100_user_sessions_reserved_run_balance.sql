-- Task #2481: prepareNewRun race-condition fix.
-- Adds a nullable integer column to user_sessions that records the run balance
-- that was pre-deducted by /api/public/prepare-new-run. When this column is
-- non-null, /api/public/run's atomicClaimSessionToken knows the balance has
-- already been charged and must NOT deduct again. When null, the run-start
-- handler is in the bypass case and performs the deduction itself.
ALTER TABLE user_sessions
  ADD COLUMN IF NOT EXISTS reserved_run_balance INTEGER DEFAULT NULL;
