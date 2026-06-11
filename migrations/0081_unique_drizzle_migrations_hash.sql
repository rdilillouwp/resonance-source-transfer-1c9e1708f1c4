-- Deduplicate any existing duplicate hash rows, keeping the row with the lowest id.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE id NOT IN (
  SELECT MIN(id)
  FROM "drizzle"."__drizzle_migrations"
  GROUP BY hash
);
--> statement-breakpoint
-- Add a unique index on hash to prevent future duplicate accumulation.
CREATE UNIQUE INDEX IF NOT EXISTS "drizzle_migrations_hash_unique"
  ON "drizzle"."__drizzle_migrations" (hash);
