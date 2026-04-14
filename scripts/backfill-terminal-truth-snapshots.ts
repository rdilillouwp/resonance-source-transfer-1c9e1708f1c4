/**
 * Task #650: Backfill terminalTruthSnapshot for existing completed sessions
 *
 * This script creates snapshots for all completed sessions that were finalized
 * before the Task #650 contract was in place (snapshotStatus IS NULL).
 *
 * Run with: npx tsx scripts/backfill-terminal-truth-snapshots.ts
 * Flags:
 *   --dry-run   Log which sessions would be backfilled, but write nothing
 *   --limit N   Process at most N sessions (default: 500)
 *   --batch N   DB fetch batch size (default: 50)
 */

import "dotenv/config";
import { eq, isNull, inArray, sql } from "drizzle-orm";
import { db } from "../server/db";
import { sessions } from "../shared/schema";
import { createTerminalTruthSnapshot } from "../server/lib/runtime/terminal-truth-snapshot";

const DRY_RUN = process.argv.includes("--dry-run");
const LIMIT_IDX = process.argv.indexOf("--limit");
const LIMIT = LIMIT_IDX !== -1 ? parseInt(process.argv[LIMIT_IDX + 1], 10) : 500;
const BATCH_IDX = process.argv.indexOf("--batch");
const BATCH_SIZE = BATCH_IDX !== -1 ? parseInt(process.argv[BATCH_IDX + 1], 10) : 50;

async function backfill() {
  console.log(`[BACKFILL] Starting terminalTruthSnapshot backfill — dry-run=${DRY_RUN} limit=${LIMIT} batchSize=${BATCH_SIZE}`);

  const candidates = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      sql`status IN ('completed', 'hardlocked', 'hardlocked_reviewable') AND snapshot_status IS NULL`
    )
    .limit(LIMIT);

  console.log(`[BACKFILL] Found ${candidates.length} sessions without a snapshot`);

  let processed = 0;
  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
    const batch = candidates.slice(i, i + BATCH_SIZE);
    await Promise.all(batch.map(async ({ id }) => {
      try {
        if (DRY_RUN) {
          console.log(`[BACKFILL][DRY-RUN] Would create snapshot for session ${id}`);
          processed++;
          return;
        }
        const snap = await createTerminalTruthSnapshot(id, { initialDeliveryStatus: "unknown" });
        console.log(`[BACKFILL] Session ${id}: OK — class=${snap.terminalClass} benchmarkEligible=${snap.benchmarkEligible}`);
        succeeded++;
      } catch (err) {
        console.error(`[BACKFILL] Session ${id}: FAILED —`, err instanceof Error ? err.message : err);
        failed++;
      }
      processed++;
    }));

    console.log(`[BACKFILL] Progress: ${processed}/${candidates.length} (succeeded=${succeeded} failed=${failed})`);
  }

  console.log(`[BACKFILL] Complete — processed=${processed} succeeded=${succeeded} failed=${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}

backfill().catch(err => {
  console.error("[BACKFILL] Fatal error:", err);
  process.exit(1);
});
