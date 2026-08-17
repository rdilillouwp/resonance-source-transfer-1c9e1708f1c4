#!/usr/bin/env tsx
/**
 * One-time reset: NULL out all objective_scores (2026-05-28)
 *
 * Context
 * -------
 * The auto-scorer fired on every completed session regardless of execution_mode.
 * Analysis (Task #1732) showed:
 *   - 455 admin sessions had scores; 97% (442) predated the route_family routing
 *     system and ran on an older synthesis engine, producing artificially short output
 *   - 548 user sessions had scores; 68% (370) were also pre-route-family
 *   - Contaminated win-rate: PROTOCOL_WIN 612, BASELINE_WIN 508, TIE 368 (total 1,520)
 *   - Modern admin runs WITH route_family produce avg 18,557 chars synthesis vs
 *     user avg 6,409 — the apparent "admin loses" signal was entirely historical noise
 *
 * Fix applied alongside this reset
 * ---------------------------------
 * server/routes.ts (two sites): added `executionMode !== "admin"` guard so admin
 * sessions no longer accumulate objective_scores automatically post-completion.
 * On-demand scoring via GET /api/sessions/:id/objective-scores is unaffected.
 *
 * What this script does
 * ----------------------
 * Nulls objective_scores on ALL sessions (admin + user) so win-rate accumulates
 * only from fresh user-mode runs on the current synthesis engine going forward.
 *
 * Result: 1,520 rows cleared (confirmed 2026-05-28T15:37 UTC).
 *
 * This script is idempotent — safe to re-run (no-op if already cleared).
 */

import { Pool } from "pg";

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const result = await pool.query(
      "UPDATE sessions SET objective_scores = NULL WHERE objective_scores IS NOT NULL RETURNING id"
    );
    console.log(`[reset-objective-scores] Cleared ${result.rowCount} row(s).`);
    if (result.rowCount === 0) {
      console.log("[reset-objective-scores] Already clean — no-op.");
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("[reset-objective-scores] FAILED:", err);
  process.exit(1);
});
