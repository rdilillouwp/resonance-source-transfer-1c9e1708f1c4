-- Persist the symmetric blind content-quality comparison independently from
-- the existing objective outcome/process score. JSONB retains the complete
-- baseline and pipeline judge results, including parse state and provenance;
-- scalar columns support honest aggregation without treating judge failures
-- as neutral scores.

ALTER TABLE "benchmark_results"
  ADD COLUMN IF NOT EXISTS "content_quality_result" jsonb,
  ADD COLUMN IF NOT EXISTS "content_quality_score_baseline" real,
  ADD COLUMN IF NOT EXISTS "content_quality_score_pipeline" real,
  ADD COLUMN IF NOT EXISTS "content_quality_margin" real,
  ADD COLUMN IF NOT EXISTS "content_quality_verdict" text,
  ADD COLUMN IF NOT EXISTS "content_quality_parse_succeeded_baseline" boolean,
  ADD COLUMN IF NOT EXISTS "content_quality_parse_succeeded_pipeline" boolean,
  ADD COLUMN IF NOT EXISTS "practical_helpfulness_score_baseline" real,
  ADD COLUMN IF NOT EXISTS "practical_helpfulness_score_pipeline" real,
  ADD COLUMN IF NOT EXISTS "confidence_expression_score_baseline" real,
  ADD COLUMN IF NOT EXISTS "confidence_expression_score_pipeline" real;
