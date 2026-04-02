ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "output_status" text;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "final_status" text;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "failure_reason" text;
