/**
 * Boot-time idempotent schema patches.
 *
 * Background (Task #1226 follow-on, 2026-05-01): `shared/schema.ts` declared
 * `ip_bans.expires_at` (Task #1202 Phase A) but the corresponding column was
 * never authored as a migration, so production deployments shipped with the
 * column missing on the database side. Every non-admin, non-localhost,
 * non-bypass call to `/api/public/run` then crashed inside `getIpBan` with
 * `column "expires_at" does not exist`, returning a generic 500 to the public.
 *
 * Replit deployments do NOT run `drizzle-kit migrate` automatically (the
 * `start` script is just `node dist/index.cjs`), and the database skill is
 * read-only against the production replica from the agent side. To restore
 * parity without a separate operator round-trip, this module applies a small,
 * idempotent set of `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` statements at
 * boot, BEFORE the HTTP listener binds. Existing rows are left untouched and
 * the operation is a no-op once the column is present, so re-deploys are
 * safe.
 *
 * Scope discipline: only column additions that are already declared in
 * `shared/schema.ts` (and therefore expected by the running query layer) and
 * that the migrations/ directory does NOT actually create on a fresh apply.
 * For every patch added here, also commit the matching `migrations/*.sql`
 * file so fresh deployments get the column at bootstrap time too.
 */
import { sql } from "drizzle-orm";
import { db } from "../../db";

interface SchemaPatch {
  /** Human-readable identifier used in boot logs. */
  id: string;
  /** Idempotent DDL — must be safe to re-run on every boot. */
  statement: ReturnType<typeof sql>;
}

const PATCHES: SchemaPatch[] = [
  {
    id: "ip_bans.expires_at",
    statement: sql`ALTER TABLE "ip_bans" ADD COLUMN IF NOT EXISTS "expires_at" timestamp`,
  },
];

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
