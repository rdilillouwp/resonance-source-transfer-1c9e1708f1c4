#!/usr/bin/env npx tsx
/**
 * Fix 7 — DATA REPAIR: Contradictory publication_state rows.
 *
 * Identifies and repairs sessions where publication_state is certified but the
 * session status or final_status is in a failure/in-flight category — creating
 * the illegal certified+failed, certified+degraded, or certified+in_progress
 * tuples confirmed by the production audit.
 *
 * Safe to run multiple times (idempotent). Each repaired row is logged with:
 *   session_id | old_publication_state | new_publication_state | reason
 *
 * DRY_RUN mode: set DRY_RUN=1 to log without writing.
 *
 * Usage:
 *   npx tsx scripts/repair-contradictory-publication-states.ts
 *   DRY_RUN=1 npx tsx scripts/repair-contradictory-publication-states.ts
 */

import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { sql, eq } from "drizzle-orm";
import { sessions } from "../shared/schema";

const DRY_RUN = process.env.DRY_RUN === "1";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool);

// ─── Contradiction criteria ────────────────────────────────────────────────
// A row is contradictory if publication_state = 'certified' AND EITHER:
//   (a) status ∈ {failed, running, in_progress, finalizing}
//   (b) final_status ∈ {failed, degraded, in_progress, hardlocked, knowledge_gap}
//   (c) output_status ∈ {failed, withheld, hardlocked}
//
// Repair strategy: set publication_state → 'failed' (the conservatively
// correct value when the session did not cleanly reach a certified terminal
// state). This matches what Fix 4 now writes at the persistence layer.
// ──────────────────────────────────────────────────────────────────────────

const BAD_STATUS = ["failed", "running", "in_progress", "finalizing"];
const BAD_FINAL_STATUS = ["failed", "degraded", "in_progress", "hardlocked", "knowledge_gap"];
const BAD_OUTPUT_STATUS = ["failed", "withheld", "hardlocked"];

interface ContradictoryRow {
  id: number;
  status: string | null;
  finalStatus: string | null;
  outputStatus: string | null;
  publicationState: string | null;
  reason: string;
}

async function findContradictions(): Promise<ContradictoryRow[]> {
  const rows = await db
    .select({
      id: sessions.id,
      status: sessions.status,
      finalStatus: sessions.finalStatus,
      outputStatus: sessions.outputStatus,
      publicationState: sessions.publicationState,
    })
    .from(sessions)
    .where(eq(sessions.publicationState, "certified"));

  const contradictions: ContradictoryRow[] = [];

  for (const row of rows) {
    const reasons: string[] = [];

    if (row.status && BAD_STATUS.includes(row.status)) {
      reasons.push(`status='${row.status}' incompatible with certified`);
    }
    if (row.finalStatus && BAD_FINAL_STATUS.includes(row.finalStatus)) {
      reasons.push(`final_status='${row.finalStatus}' incompatible with certified`);
    }
    if (row.outputStatus && BAD_OUTPUT_STATUS.includes(row.outputStatus)) {
      reasons.push(`output_status='${row.outputStatus}' incompatible with certified`);
    }

    if (reasons.length > 0) {
      contradictions.push({
        id: row.id,
        status: row.status ?? null,
        finalStatus: row.finalStatus ?? null,
        outputStatus: row.outputStatus ?? null,
        publicationState: row.publicationState ?? null,
        reason: reasons.join("; "),
      });
    }
  }

  return contradictions;
}

async function run() {
  console.log(`[repair-publication-states] ${DRY_RUN ? "DRY RUN" : "LIVE"} — scanning for contradictory rows...`);

  const contradictions = await findContradictions();

  if (contradictions.length === 0) {
    console.log("[repair-publication-states] ✓ PASS — no contradictory rows found.");
    await pool.end();
    process.exit(0);
  }

  console.log(`[repair-publication-states] Found ${contradictions.length} contradictory row(s):`);
  console.log("");

  let repaired = 0;
  let failed = 0;

  for (const row of contradictions) {
    const newState = "failed";
    console.log(
      `  session_id=${row.id} | ` +
      `old_pub='${row.publicationState}' → new_pub='${newState}' | ` +
      `status='${row.status}' final='${row.finalStatus}' output='${row.outputStatus}' | ` +
      `reason: ${row.reason}`,
    );

    if (!DRY_RUN) {
      try {
        await db
          .update(sessions)
          .set({ publicationState: newState })
          .where(eq(sessions.id, row.id));
        repaired++;
      } catch (err) {
        console.error(`  ✗ FAILED to repair session ${row.id}:`, err instanceof Error ? err.message : String(err));
        failed++;
      }
    }
  }

  console.log("");
  if (DRY_RUN) {
    console.log(`[repair-publication-states] DRY RUN complete. ${contradictions.length} row(s) would be repaired. Set DRY_RUN=0 to apply.`);
  } else {
    console.log(
      `[repair-publication-states] Repair complete. ` +
      `repaired=${repaired} failed=${failed} total=${contradictions.length}`,
    );
    if (failed > 0) {
      process.exitCode = 1;
    }
  }

  await pool.end();
}

run().catch((err) => {
  console.error("[repair-publication-states] Fatal error:", err);
  process.exit(1);
});
