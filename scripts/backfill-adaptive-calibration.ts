#!/usr/bin/env tsx
// ═══════════════════════════════════════════════════════════════════════════
// Task #1365 — One-time backfill: set adaptive_calibration_enabled = true on
// every invite_codes row where it is currently false or NULL.
//
// Context: The schema column defaults to true for all new rows. Legacy rows
// created before the default was established, or rows explicitly set to false,
// are the only candidates. This backfill ensures every existing invite code
// can participate in the adaptive calibration system activated in Task #1365.
//
// Idempotent. Safe to re-run: only touches rows that still have the old value.
//
// Usage (dry-run, shows count only):
//   npx tsx scripts/backfill-adaptive-calibration.ts
//
// Usage (apply changes):
//   npx tsx scripts/backfill-adaptive-calibration.ts --apply
//
// Exit codes:
//   0 — success (zero or more rows updated)
//   1 — DATABASE_URL missing / connection error
// ═══════════════════════════════════════════════════════════════════════════

import { or, isNull, eq } from "drizzle-orm";
import { db, pool } from "../server/db";
import { inviteCodes } from "@shared/schema";

const apply = process.argv.includes("--apply");

async function main(): Promise<number> {
  if (!process.env.DATABASE_URL) {
    console.error("[backfill-adaptive-calibration] DATABASE_URL is not set.");
    return 1;
  }

  const candidates = await db
    .select({ id: inviteCodes.id, code: inviteCodes.code, current: inviteCodes.adaptiveCalibrationEnabled })
    .from(inviteCodes)
    .where(or(isNull(inviteCodes.adaptiveCalibrationEnabled), eq(inviteCodes.adaptiveCalibrationEnabled, false)));

  console.log(`[backfill-adaptive-calibration] candidates: ${candidates.length} (apply=${apply})`);

  if (candidates.length === 0) {
    console.log("[backfill-adaptive-calibration] Nothing to update — all rows already have adaptive_calibration_enabled = true.");
    await pool.end();
    return 0;
  }

  for (const row of candidates) {
    console.log(`  id=${row.id} code=${row.code} current=${row.current}`);
  }

  if (!apply) {
    console.log("[backfill-adaptive-calibration] Dry-run complete. Pass --apply to write changes.");
    await pool.end();
    return 0;
  }

  const result = await db
    .update(inviteCodes)
    .set({ adaptiveCalibrationEnabled: true })
    .where(or(isNull(inviteCodes.adaptiveCalibrationEnabled), eq(inviteCodes.adaptiveCalibrationEnabled, false)));

  console.log(`[backfill-adaptive-calibration] Updated rows. Done.`);
  await pool.end();
  return 0;
}

main().then(process.exit).catch(err => {
  console.error("[backfill-adaptive-calibration] Fatal error:", err);
  process.exit(1);
});
