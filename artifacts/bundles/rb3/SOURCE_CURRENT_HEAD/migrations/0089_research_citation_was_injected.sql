-- Migration 0089: Per-citation injection tracking for real-time academic retrieval (Task #2347)
-- Records whether a retrieved paper was ultimately written into the phase-1 LLM
-- context block (respecting the 6,000-char combined / 2,000-char academic cap).
-- Enables the trustworthiness summary to report retrieved/accepted/rejected/injected
-- counts with accurate labels. Default false preserves existing row semantics.

ALTER TABLE research_citations ADD COLUMN IF NOT EXISTS was_injected boolean NOT NULL DEFAULT false;
