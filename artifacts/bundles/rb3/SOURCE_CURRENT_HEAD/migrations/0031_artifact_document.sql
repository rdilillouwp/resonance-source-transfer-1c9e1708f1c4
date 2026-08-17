-- Task #961: Persisted ArtifactDocument + discrete falsifiability fields.
--
-- Adds four columns to `sessions`:
--   * artifact_document            — full typed ArtifactDocument JSON built
--                                    by the deterministic builder at
--                                    finalization time.
--   * falsifiability_condition     — the single observable condition that
--                                    would invalidate the conclusion.
--   * falsifiability_timeframe     — concrete timeframe (e.g. "30 days").
--   * falsifiability_conclusion_id — stable id of the bound conclusion.
--
-- Discrete falsifiability columns mirror what's nested inside the artifact
-- JSON so admin/report queries can filter without JSON path expressions.
-- All columns are NULLable: legacy rows pre-dating this migration and runs
-- where the builder cannot defensibly produce a document keep NULL, and
-- readers fall back to building lazily / to the legacy public-response
-- renderer.

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS artifact_document jsonb;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS falsifiability_condition text;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS falsifiability_timeframe text;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS falsifiability_conclusion_id text;
