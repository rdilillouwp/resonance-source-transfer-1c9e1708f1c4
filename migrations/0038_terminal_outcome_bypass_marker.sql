-- Task #1168 — Unify output pipeline through truth integrity gate.
--
-- WHY THIS EXISTS:
--   Task #1168 unifies every user-visible body production through
--   `truthIntegrityGate(...)`, removing the resolver's inline
--   `buildWithheldFinalAnswer` shortcut at 5 sites that bypassed the
--   gate. Two new sessions columns are required to track the new
--   invariants the gate enforces:
--
--     1. `synthesized_output_stale` — when the gate's chosenSource is
--        NOT "synth" (baseline / recovery / none), the resolver MUST
--        NOT overwrite the `synthesized_output` column. Setting this
--        flag to true tells downstream readers (admin / audit) that the
--        published body lives in the AI envelope mirror
--        (publicResponse.finalAnswer), not in the synthesized_output
--        column. Stops historical synth bodies from being silently
--        replaced with non-synth published bodies.
--
--     2. `has_bypass_bug` — flags sessions whose terminal-outcome
--        resolution went through the pre-Task-#1168 inline
--        `buildWithheldFinalAnswer` bypass path. Defaults to FALSE on
--        every fresh write under the new code; populated to TRUE only
--        by the controlled migration in Task #1170 (which classifies
--        historical sessions whose stored body was assembled outside
--        the gate). Keeps fix-forward and historical attribution
--        cleanly separated.
--
-- BACKFILL:
--   No backfill in this migration. Both columns default to FALSE so
--   every existing row implicitly carries (stale=false, bypassBug=false)
--   on rollout. Task #1170's controlled migration will sweep historical
--   sessions and flip `has_bypass_bug` to TRUE where the stored body
--   demonstrably came from the legacy bypass path. `synthesized_output_stale`
--   is only meaningful on rows persisted by the new resolver; it stays
--   FALSE on legacy rows by definition.

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS synthesized_output_stale BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS has_bypass_bug BOOLEAN NOT NULL DEFAULT FALSE;
