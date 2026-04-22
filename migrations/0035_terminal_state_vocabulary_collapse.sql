-- Task #993: Internal Terminal-State Vocabulary Collapse.
--
-- Rewrites the persisted `sessions.terminal_assessment.delivery_tier`
-- jsonb field from the legacy uppercase vocabulary to the canonical
-- lowercase `TerminalState` enum (`certified | advisory | withheld`).
--
-- Mapping (lossless under the new schema):
--
--   "CERTIFIED"   -> "certified"
--   "PROVISIONAL" -> "advisory"
--   "FAILED"      -> "withheld"  + technical_failure_code = "legacy_failed_state"
--
-- The technical_failure_code synthesis preserves the "system-could-not-
-- produce" signal that the prior FAILED bucket carried (admin views and
-- the diff tool still distinguish a legacy technical failure from an
-- operator/safety refusal).
--
-- Idempotent: re-applying is a no-op because the WHERE clauses match the
-- legacy uppercase tokens only. Reversible via the documented rollback
-- block at the bottom (commented; uncomment + run manually only if a
-- ROLLBACK is required).
--
-- Read paths additionally apply `coerceTerminalAssessment()` from
-- shared/delivery-tier.ts so any row that escapes this backfill (e.g.
-- written by an old replica during the deploy window) is still
-- normalized to canonical before it reaches the wire.

-- ── FORWARD ────────────────────────────────────────────────────────────────

-- 1. CERTIFIED → certified
UPDATE sessions
SET terminal_assessment =
  jsonb_set(terminal_assessment, '{delivery_tier}', '"certified"'::jsonb, false)
WHERE terminal_assessment IS NOT NULL
  AND terminal_assessment->>'delivery_tier' = 'CERTIFIED';

-- 2. PROVISIONAL → advisory
UPDATE sessions
SET terminal_assessment =
  jsonb_set(terminal_assessment, '{delivery_tier}', '"advisory"'::jsonb, false)
WHERE terminal_assessment IS NOT NULL
  AND terminal_assessment->>'delivery_tier' = 'PROVISIONAL';

-- 3. FAILED → withheld + technical_failure_code = "legacy_failed_state"
UPDATE sessions
SET terminal_assessment =
  jsonb_set(
    jsonb_set(terminal_assessment, '{delivery_tier}', '"withheld"'::jsonb, false),
    '{technical_failure_code}',
    '"legacy_failed_state"'::jsonb,
    true
  )
WHERE terminal_assessment IS NOT NULL
  AND terminal_assessment->>'delivery_tier' = 'FAILED';

-- 4. Catch-all for any other historical noncanonical token ever written
-- (e.g. transitional values like "degraded" or stray casing). These are
-- collapsed to `withheld` + technical_failure_code="legacy_unknown_state"
-- so the column is guaranteed canonical-only after this migration applies.
UPDATE sessions
SET terminal_assessment =
  jsonb_set(
    jsonb_set(terminal_assessment, '{delivery_tier}', '"withheld"'::jsonb, false),
    '{technical_failure_code}',
    '"legacy_unknown_state"'::jsonb,
    true
  )
WHERE terminal_assessment IS NOT NULL
  AND terminal_assessment ? 'delivery_tier'
  AND terminal_assessment->>'delivery_tier' NOT IN
    ('certified', 'advisory', 'withheld');

-- ── ROLLBACK (manual; commented) ───────────────────────────────────────────
--
-- UPDATE sessions
-- SET terminal_assessment =
--   jsonb_set(terminal_assessment, '{delivery_tier}', '"CERTIFIED"'::jsonb, false)
-- WHERE terminal_assessment IS NOT NULL
--   AND terminal_assessment->>'delivery_tier' = 'certified';
--
-- UPDATE sessions
-- SET terminal_assessment =
--   jsonb_set(terminal_assessment, '{delivery_tier}', '"PROVISIONAL"'::jsonb, false)
-- WHERE terminal_assessment IS NOT NULL
--   AND terminal_assessment->>'delivery_tier' = 'advisory';
--
-- UPDATE sessions
-- SET terminal_assessment =
--   jsonb_set(
--     terminal_assessment - 'technical_failure_code',
--     '{delivery_tier}',
--     '"FAILED"'::jsonb,
--     false
--   )
-- WHERE terminal_assessment IS NOT NULL
--   AND terminal_assessment->>'delivery_tier' = 'withheld'
--   AND terminal_assessment->>'technical_failure_code' = 'legacy_failed_state';
