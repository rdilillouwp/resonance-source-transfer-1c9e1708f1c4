-- Normalize all existing invite_codes.code values to uppercase
-- to align with the createInviteCode() normalization fix (Task #1322).
-- This ensures legacy lowercase codes are reachable via the toUpperCase() lookup.

-- Handle potential unique constraint violations: if an uppercase variant of a
-- lowercase code already exists (e.g. both 'fix35' and 'FIX35' in DB), delete
-- the unused/unreachable lowercase duplicate before normalizing.
DELETE FROM invite_codes lc
WHERE lc.code != UPPER(lc.code)
  AND EXISTS (
    SELECT 1 FROM invite_codes uc
    WHERE uc.code = UPPER(lc.code)
      AND uc.id != lc.id
  );

-- Now safely uppercase any remaining lowercase codes.
UPDATE invite_codes
SET code = UPPER(code)
WHERE code != UPPER(code);
