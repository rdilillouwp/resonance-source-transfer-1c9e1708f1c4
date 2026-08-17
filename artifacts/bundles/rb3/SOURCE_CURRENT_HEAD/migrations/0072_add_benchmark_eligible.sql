ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "benchmark_eligible" boolean DEFAULT false;
