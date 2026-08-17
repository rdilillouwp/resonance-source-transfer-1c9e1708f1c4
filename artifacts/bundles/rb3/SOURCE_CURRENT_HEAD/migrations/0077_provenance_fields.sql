-- BUG-008: Persist 6 provenance fields as schema-backed columns.
-- These fields were previously only stored in the in-memory adaptiveIntelligence
-- JSONB blob and were permanently lost after the session was garbage-collected.
-- Promoting them to schema-backed columns makes them available for admin queries,
-- audit exports, and post-session replay without requiring a JSON parse.
--
-- synthesis_route               — which synthesis ladder step produced the answer
--                                 (e.g. "primary", "advisory_recovery", "rescue")
-- recommendation_direction      — the direction of the recommendation (e.g. "pro",
--                                 "con", "neutral")
-- recommendation_strength       — the strength of the recommendation (e.g. "strong",
--                                 "moderate", "weak")
-- recommendation_position       — the position encoding used in the recommendation
-- advisory_recovery_triggered   — true when finalPublicAnswerSource === "advisory_recovery"
-- publication_recovery_triggered — true when the rescue path promoted withheld→advisory

ALTER TABLE "sessions"
  ADD COLUMN IF NOT EXISTS "synthesis_route" text;--> statement-breakpoint
ALTER TABLE "sessions"
  ADD COLUMN IF NOT EXISTS "recommendation_direction" text;--> statement-breakpoint
ALTER TABLE "sessions"
  ADD COLUMN IF NOT EXISTS "recommendation_strength" text;--> statement-breakpoint
ALTER TABLE "sessions"
  ADD COLUMN IF NOT EXISTS "recommendation_position" text;--> statement-breakpoint
ALTER TABLE "sessions"
  ADD COLUMN IF NOT EXISTS "advisory_recovery_triggered" boolean;--> statement-breakpoint
ALTER TABLE "sessions"
  ADD COLUMN IF NOT EXISTS "publication_recovery_triggered" boolean;
