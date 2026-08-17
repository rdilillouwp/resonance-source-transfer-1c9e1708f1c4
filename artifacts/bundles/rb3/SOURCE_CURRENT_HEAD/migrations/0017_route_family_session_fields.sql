ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "route_family" text;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "route_family_confidence" real;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "route_family_signals_matched" text;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "route_family_classifier_version" text;
