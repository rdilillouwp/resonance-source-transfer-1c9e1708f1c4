/**
 * Boot-time idempotent schema patches (currently a no-op safety hook).
 *
 * History: this module was introduced as a Task #1226 follow-on to repair a
 * production gap where `shared/schema.ts` declared `ip_bans.expires_at`
 * (Task #1202 Phase A) but no migration file actually created the column,
 * causing every non-admin, non-bypass call to `/api/public/run` to crash
 * inside `getIpBan` with `column "expires_at" does not exist`. Replit
 * deployments do NOT run `drizzle-kit migrate` automatically (the `start`
 * script is just `node dist/index.cjs`), so an idempotent boot-time
 * `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` was applied here as a
 * stop-gap.
 *
 * As of Task #1470 the `ip_bans.expires_at` patch is fully represented by
 * `migrations/0040_ip_bans_expires_at.sql` and the `PATCHES` array below is
 * intentionally empty. `ensureSchemaPatches()` is preserved as a no-op
 * safety hook so a future emergency column patch can be added without
 * re-introducing the seed-runner entry, but new schema work should land as
 * a versioned migration in `migrations/` first and only fall back to this
 * file if a deploy-side gap is discovered after the fact.
 *
 * Scope discipline (when this list is non-empty): only column additions
 * that are already declared in `shared/schema.ts` and that the
 * `migrations/` directory does NOT yet create on a fresh apply. Every entry
 * added here MUST be paired with a matching `migrations/*.sql` file so
 * fresh deployments converge to the same schema.
 */
import { sql } from "drizzle-orm";
import { db } from "../../db";

interface SchemaPatch {
  /** Human-readable identifier used in boot logs. */
  id: string;
  /** Idempotent DDL — must be safe to re-run on every boot. */
  statement: ReturnType<typeof sql>;
}

// Task #1470: ip_bans.expires_at was promoted to migrations/0040_ip_bans_expires_at.sql,
// so the inline boot patch is no longer required. This list is intentionally
// empty; ensureSchemaPatches() remains as a no-op safety hook so future
// emergency column patches can be wired in without re-introducing the seed entry.
const PATCHES: SchemaPatch[] = [];

export async function ensureSchemaPatches(): Promise<void> {
  for (const patch of PATCHES) {
    try {
      await db.execute(patch.statement);
      console.log(`[BOOT] schema-patch ok: ${patch.id}`);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      // Surface and re-throw so the boot sequence fails closed (matches the
      // semantics of every other entry in `requiredSeeds`).
      console.error(`[BOOT] schema-patch FAIL: ${patch.id} — ${reason}`);
      throw err;
    }
  }
}
