-- Task #967: Adaptive Decision Calibration.
--
-- Stores per-context calibration profiles aggregated from resolved
-- falsifiability records. One row per context_key. Profiles are read at
-- synthesis time to derive bounded presentation/gating adjustments.
--
-- Calibration is internal-only: it modifies presentation (confidence
-- posture cap, decision strength cap, downgrade-threshold tightening)
-- but NEVER reasoning, content, or past artifacts. Sparse / noisy
-- profiles are skipped entirely (default behavior preserved).

CREATE TABLE IF NOT EXISTS decision_calibration_profiles (
  id                          serial PRIMARY KEY,
  context_key                 text NOT NULL UNIQUE,
  total_runs                  integer NOT NULL DEFAULT 0,
  resolved_runs               integer NOT NULL DEFAULT 0,
  held_count                  integer NOT NULL DEFAULT 0,
  falsified_count             integer NOT NULL DEFAULT 0,
  inconclusive_count          integer NOT NULL DEFAULT 0,
  disagreement_count          integer NOT NULL DEFAULT 0,
  -- Stored as floats in [0,1].
  held_rate                   real NOT NULL DEFAULT 0,
  falsified_rate              real NOT NULL DEFAULT 0,
  disagreement_rate           real NOT NULL DEFAULT 0,
  -- avg evidence composition fractions { verified, assumptions, inferred }.
  avg_verified_ratio          real NOT NULL DEFAULT 0,
  avg_assumptions_ratio       real NOT NULL DEFAULT 0,
  avg_inferred_ratio          real NOT NULL DEFAULT 0,
  -- avg reversibility class (categorical mode persisted as text).
  avg_reversibility_class     text,
  updated_at                  timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS decision_calibration_profiles_updated_idx
  ON decision_calibration_profiles (updated_at);

-- Idempotency ledger: each resolved falsifiability record may only ever
-- be folded into a profile once. The unique constraint on
-- falsifiability_record_id, combined with INSERT ... ON CONFLICT DO
-- NOTHING in the updater, makes profile updates overlap-safe across
-- concurrent evaluator ticks (no double-count, no last-write-wins drop).
CREATE TABLE IF NOT EXISTS decision_calibration_processed_resolutions (
  id                          serial PRIMARY KEY,
  falsifiability_record_id    integer NOT NULL UNIQUE,
  context_key                 text NOT NULL,
  resolved_status             text NOT NULL,
  processed_at                timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS decision_calibration_processed_context_idx
  ON decision_calibration_processed_resolutions (context_key);
