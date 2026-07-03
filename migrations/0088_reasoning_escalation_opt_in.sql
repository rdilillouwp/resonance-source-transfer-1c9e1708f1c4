-- Migration 0088: Per-run paid opt-in for deeper reasoning escalation (Task #2268)
-- Records a single session's user choice to opt into o3 model substitution for
-- GovernorTier HIGH OpenAI sessions, charged via the existing invite-code/credit
-- deduction mechanism at run start. Distinct from the global platform flag
-- featureFlags.reasoningEscalationEnabled; default false preserves today's behavior
-- for every existing and future row that does not explicitly opt in.

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS reasoning_escalation_opt_in boolean NOT NULL DEFAULT false;
