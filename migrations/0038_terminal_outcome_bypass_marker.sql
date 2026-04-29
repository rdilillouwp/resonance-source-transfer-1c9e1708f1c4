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
--        every fresh write under the new code. Historical sessions are
--        backfilled by the UPDATE block below (no historical body is
--        rewritten — only the diagnostic flag is set). This satisfies
--        Task #1168 pre-flight item #12 ("Affected sessions tagged
--        `hasBypassBug = true`. No retroactive rewrites performed.").
--
-- BACKFILL DETECTION:
--   The pre-Task-#1168 resolver assembled withhold envelopes inline
--   from per-cause `(why, whatWouldBeNeeded)` tuples — e.g. "the
--   answer drifted from the validated grounding", "banned phrasing
--   was detected", etc. The Task #1168 unification routes EVERY
--   withhold through `buildWithheldFinalAnswer(PUBLIC_WITHHELD_ANSWER_PARTS)`
--   which always emits the canonical `Why:` fragment "the run did not
--   produce a usable answer body" (see shared/terminal-outcome.ts and
--   shared/source-precedence.ts canonical detector constants).
--
--   So the legacy direct-build sessions are PRECISELY those rows where:
--     a) `publication_state = 'withheld'`,
--     b) `final_answer` starts with the canonical envelope lead
--        ("I can't release a reliable answer for this."), AND
--     c) `final_answer` does NOT contain the canonical Why fragment.
--
--   This 3-condition test is exact: any session whose stored body has
--   the envelope lead but a NON-canonical Why fragment came from the
--   legacy inline builder. Bodies persisted by the new gate either
--   contain the canonical Why fragment OR are not withhold envelopes.
--
--   `synthesized_output_stale` has no historical analogue (it tracks
--   the new resolver's scoped overwrite rule, which legacy rows never
--   experienced). It stays FALSE on every legacy row by definition.

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS synthesized_output_stale BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS has_bypass_bug BOOLEAN NOT NULL DEFAULT FALSE;

-- Historical backfill — tag legacy bypass-bug sessions WITHOUT rewriting
-- any stored body. The detector tracks the canned-envelope fragments
-- pinned in shared/source-precedence.ts:
--   CANNED_NO_USABLE_ANSWER_LEAD          = 'I can''t release a reliable answer for this.'
--   CANNED_NO_USABLE_ANSWER_WHY_FRAGMENT  = 'the run did not produce a usable answer body'
-- A row whose body has the LEAD but lacks the canonical WHY fragment
-- demonstrably came from the pre-#1168 inline builder.
--
-- The `publication_state` and `final_answer` columns are owned by the
-- drizzle baseline (shared/schema.ts) and are NOT created by any
-- committed `.sql` file in this directory. The fresh-apply check in
-- scripts/verify-migrations.ts deliberately skips drizzle-owned
-- columns, so this backfill is wrapped in a defensive DO-block that
-- only runs when both columns are physically present (i.e. in any
-- environment where `npm run db:push` has materialised the drizzle
-- schema). On the fresh-apply test fixture the block is a no-op.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'sessions'
      AND column_name = 'publication_state'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'sessions'
      AND column_name = 'final_answer'
  ) THEN
    UPDATE sessions
    SET has_bypass_bug = TRUE
    WHERE publication_state = 'withheld'
      AND final_answer IS NOT NULL
      AND position('I can''t release a reliable answer for this.' IN final_answer) = 1
      AND position('the run did not produce a usable answer body' IN final_answer) = 0
      AND has_bypass_bug = FALSE;
  END IF;
END
$$;
