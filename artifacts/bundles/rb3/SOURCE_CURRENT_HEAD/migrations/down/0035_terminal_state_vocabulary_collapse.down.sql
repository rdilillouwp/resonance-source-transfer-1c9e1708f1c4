-- DOWN migration for 0035_terminal_state_vocabulary_collapse.sql (Task #993).
--
-- Restores the legacy uppercase delivery_tier vocabulary inside
-- `sessions.terminal_assessment` jsonb. Apply manually with:
--
--   psql "$DATABASE_URL" -f migrations/down/0035_terminal_state_vocabulary_collapse.down.sql
--
-- Lossless reversal of the forward migration:
--
--   "certified" -> "CERTIFIED"
--   "advisory"  -> "PROVISIONAL"
--   "withheld" + technical_failure_code = "legacy_failed_state"
--               -> "FAILED" (and the synthetic technical_failure_code is removed)
--
-- Withheld rows that lack `technical_failure_code = "legacy_failed_state"`
-- are left as-is — those represent operator/safety refusals that never
-- existed under the old vocabulary and have no legacy mapping. Idempotent:
-- re-running is a no-op once values are already uppercase.

BEGIN;

-- 1. certified → CERTIFIED
UPDATE sessions
SET terminal_assessment =
  jsonb_set(terminal_assessment, '{delivery_tier}', '"CERTIFIED"'::jsonb, false)
WHERE terminal_assessment IS NOT NULL
  AND terminal_assessment->>'delivery_tier' = 'certified';

-- 2. advisory → PROVISIONAL
UPDATE sessions
SET terminal_assessment =
  jsonb_set(terminal_assessment, '{delivery_tier}', '"PROVISIONAL"'::jsonb, false)
WHERE terminal_assessment IS NOT NULL
  AND terminal_assessment->>'delivery_tier' = 'advisory';

-- 3. withheld+legacy_failed_state → FAILED (and drop the synthetic flag)
UPDATE sessions
SET terminal_assessment =
  jsonb_set(
    terminal_assessment - 'technical_failure_code',
    '{delivery_tier}',
    '"FAILED"'::jsonb,
    false
  )
WHERE terminal_assessment IS NOT NULL
  AND terminal_assessment->>'delivery_tier' = 'withheld'
  AND terminal_assessment->>'technical_failure_code' = 'legacy_failed_state';

COMMIT;
