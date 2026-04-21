#!/usr/bin/env tsx
// ═══════════════════════════════════════════════════════════════════════════
// Task #924 — One-time backfill: persist TerminalAssessment on completed
// sessions that pre-date the persisted-tier column.
//
// Idempotent. Safe to re-run. Skips rows that already have a non-null
// `terminal_assessment` and rows whose status is not in the completed set.
//
// Usage:
//   npx tsx scripts/backfill-terminal-assessment.ts
//
// Exit codes:
//   0 — success (zero or more rows updated)
//   1 — DATABASE_URL missing / connection error
//   2 — derivation error on at least one row (other rows still backfilled)
// ═══════════════════════════════════════════════════════════════════════════

import { eq, isNull, inArray, and } from "drizzle-orm";
import { db, pool } from "../server/db";
import { sessions } from "@shared/schema";
import {
  deriveTerminalAssessmentFromSession,
  COMPLETED_SESSION_STATUSES,
  type TerminalAssessmentSourceRow,
} from "../server/lib/runtime/terminal-assessment-helpers";

async function main(): Promise<number> {
  if (!process.env.DATABASE_URL) {
    console.error("[backfill-terminal-assessment] DATABASE_URL is not set; nothing to do.");
    return 1;
  }

  const completedStatuses = Array.from(COMPLETED_SESSION_STATUSES);
  const rows = await db
    .select({
      id: sessions.id,
      outputStatus: sessions.outputStatus,
      finalStatus: sessions.finalStatus,
      synthesizedOutput: sessions.synthesizedOutput,
      standardOutput: sessions.standardOutput,
      adaptiveIntelligence: sessions.adaptiveIntelligence,
      terminalTruthSnapshot: sessions.terminalTruthSnapshot,
    })
    .from(sessions)
    .where(and(isNull(sessions.terminalAssessment), inArray(sessions.status, completedStatuses)));

  console.log(`[backfill-terminal-assessment] candidates: ${rows.length}`);

  let updated = 0;
  let errors = 0;
  for (const row of rows) {
    const source: TerminalAssessmentSourceRow = {
      outputStatus: row.outputStatus,
      finalStatus: row.finalStatus,
      synthesizedOutput: row.synthesizedOutput,
      standardOutput: row.standardOutput,
      adaptiveIntelligence: row.adaptiveIntelligence,
      terminalTruthSnapshot: row.terminalTruthSnapshot,
    };
    try {
      const assessment = deriveTerminalAssessmentFromSession(source);
      await db
        .update(sessions)
        .set({ terminalAssessment: assessment })
        .where(eq(sessions.id, row.id));
      updated += 1;
    } catch (err) {
      errors += 1;
      console.error(
        `[backfill-terminal-assessment] session ${row.id} failed:`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  console.log(
    `[backfill-terminal-assessment] done. updated=${updated} errors=${errors} skipped=${rows.length - updated - errors}`,
  );
  return errors > 0 ? 2 : 0;
}

main()
  .then(async (code) => {
    await pool.end().catch(() => {});
    process.exit(code);
  })
  .catch(async (err) => {
    console.error("[backfill-terminal-assessment] fatal:", err);
    await pool.end().catch(() => {});
    process.exit(1);
  });
