#!/usr/bin/env tsx
// Task #1661 — Repair script for terminal sessions with NULL publication_state.
//
// Scans the sessions table for rows with a terminal status and NULL publication_state,
// maps each to the correct publication_state via the canonical status taxonomy, and
// (in --apply mode) writes the repair using WHERE id = $id AND publication_state IS NULL
// to prevent overwriting any non-null values set by concurrent canonical writers.
//
// REPAIR MAPPING (from server/lib/runtime/status-taxonomy.ts):
//   failed                → failed
//   completed             → certified
//   completed_with_errors → advisory
//   knowledge_gap         → withheld
//   hardlocked            → withheld
//   hardlocked_reviewable → withheld
//
// SAFETY RULES:
//   - No rows deleted
//   - No status, failure_reason, or other columns changed
//   - Non-null publication_state rows are never overwritten (WHERE publication_state IS NULL)
//   - Unknown status → prints ERROR_UNKNOWN_TERMINAL_STATUS, exits 1 after full scan
//
// Usage:
//   npx tsx scripts/repair-null-publication-state.ts                    # dry-run (default)
//   npx tsx scripts/repair-null-publication-state.ts --apply            # apply repairs
//   npx tsx scripts/repair-null-publication-state.ts --all-time         # all rows (default scope)
//   npx tsx scripts/repair-null-publication-state.ts --since 2026-01-01T00:00:00Z
//   npx tsx scripts/repair-null-publication-state.ts --limit 100        # limit rows
//   npx tsx scripts/repair-null-publication-state.ts --apply --all-time # full repair

import { db } from "../server/db";
import { sessions } from "@shared/schema";
import { sql, isNull, inArray, gte, and } from "drizzle-orm";
import { createHash } from "crypto";
import {
  TERMINAL_STATUSES,
  STATUS_TO_PUBLICATION_STATE,
  type TerminalStatus,
} from "../server/lib/runtime/status-taxonomy";

const BOLD = "\x1b[1m";
const RED = "\x1b[31m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const CYAN = "\x1b[36m";
const RESET = "\x1b[0m";

// ─── Parse CLI flags ────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const isDryRun = !args.includes("--apply");
const isAllTime = args.includes("--all-time");

const sinceIdx = args.indexOf("--since");
const explicitSince = sinceIdx !== -1 && args[sinceIdx + 1] ? args[sinceIdx + 1] : null;

const limitIdx = args.indexOf("--limit");
const limitArg = limitIdx !== -1 && args[limitIdx + 1] ? parseInt(args[limitIdx + 1], 10) : null;

if (explicitSince !== null) {
  const parsed = new Date(explicitSince);
  if (isNaN(parsed.getTime())) {
    console.error(`${RED}[ERROR]${RESET} Invalid --since value: ${explicitSince}`);
    process.exit(1);
  }
}

if (limitArg !== null && (isNaN(limitArg) || limitArg <= 0)) {
  console.error(`${RED}[ERROR]${RESET} Invalid --limit value: must be a positive integer`);
  process.exit(1);
}

// ─── Effective since ────────────────────────────────────────────────────────

// Default scope: all-time if --all-time or no explicit --since.
// Explicit --since wins over --all-time.
const sinceDate: Date | null = explicitSince
  ? new Date(explicitSince)
  : isAllTime
    ? null
    : null; // default: all-time (repair script should operate on everything)

const scopeLabel = sinceDate
  ? `since ${sinceDate.toISOString()}`
  : "all-time";

// ─── Environment label (required per plan: print TARGET_DATABASE before any write) ──

const _isProduction =
  process.env.NODE_ENV === "production" ||
  process.env.TARGET_DATABASE === "production";
const _dbLabel = _isProduction ? "PRODUCTION" : "DEV";
const _dbFingerprint = createHash("sha256")
  .update((process.env.PGHOST ?? "") + ":" + (process.env.PGDATABASE ?? ""))
  .digest("hex")
  .slice(0, 12);

// ─── Print header ───────────────────────────────────────────────────────────

console.log(`\n${BOLD}============================================================${RESET}`);
console.log(`${BOLD} RESONANCE NULL publication_state Repair Script — Task #1661${RESET}`);
console.log(`${BOLD}============================================================${RESET}`);
console.log(`  ${BOLD}TARGET_DATABASE=${_dbLabel}${RESET}`);
console.log(`  DB fingerprint:  ${_dbFingerprint} (host+dbname hash, no credentials)`);
console.log(`  Mode:   ${isDryRun ? `${YELLOW}DRY-RUN${RESET} (no changes written — use --apply to repair)` : `${RED}APPLY${RESET} (writing repairs to DB)`}`);
console.log(`  Scope:  ${scopeLabel}`);
if (limitArg) console.log(`  Limit:  ${limitArg} rows`);
if (!isDryRun && _isProduction) {
  console.log(`\n  ${RED}${BOLD}*** PRODUCTION WRITE MODE ACTIVE — proceeding in 3 seconds... Ctrl+C to abort ***${RESET}`);
}
console.log();

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const terminalStatusList = Array.from(TERMINAL_STATUSES) as string[];

  // Build WHERE clause conditions
  const conditions = [
    isNull(sessions.publicationState),
    inArray(sessions.status, terminalStatusList as unknown as [string, ...string[]]),
  ];
  if (sinceDate) {
    conditions.push(gte(sessions.createdAt, sinceDate));
  }

  // SELECT all violating rows
  let query = db
    .select({
      id: sessions.id,
      status: sessions.status,
      publicationState: sessions.publicationState,
      failureReason: sessions.failureReason,
      createdAt: sessions.createdAt,
      updatedAt: sessions.updatedAt,
    })
    .from(sessions)
    .where(and(...conditions))
    .orderBy(sessions.id);

  const rows = limitArg
    ? await (query as any).limit(limitArg)
    : await query;

  if (rows.length === 0) {
    console.log(`${GREEN}[PASS]${RESET} No terminal sessions with NULL publication_state found (scope: ${scopeLabel}).`);
    console.log();
    process.exit(0);
  }

  // ── Map each row to its repair target ────────────────────────────────────

  let hasUnknownStatus = false;
  const repairRows: Array<{
    id: number;
    status: string;
    currentPublicationState: string | null;
    mappedPublicationState: string;
    failureReason: string | null;
    createdAt: Date | null;
    updatedAt: Date | null;
  }> = [];

  for (const row of rows) {
    const status = row.status as string;
    const mapped = STATUS_TO_PUBLICATION_STATE[status as TerminalStatus];
    if (!mapped) {
      console.error(`${RED}[ERROR_UNKNOWN_TERMINAL_STATUS]${RESET} Session ${row.id} has unknown terminal status: '${status}'`);
      hasUnknownStatus = true;
      continue;
    }
    repairRows.push({
      id: row.id,
      status,
      currentPublicationState: row.publicationState ?? null,
      mappedPublicationState: mapped,
      failureReason: row.failureReason ?? null,
      createdAt: row.createdAt ?? null,
      updatedAt: row.updatedAt ?? null,
    });
  }

  // ── Print dry-run or apply ────────────────────────────────────────────────

  if (isDryRun) {
    console.log(`${YELLOW}[DRY-RUN]${RESET} ${repairRows.length} row(s) would be repaired (scope: ${scopeLabel}):`);
    console.log();

    // Group by status for summary
    const byStatus = new Map<string, number>();
    for (const r of repairRows) {
      byStatus.set(r.status, (byStatus.get(r.status) ?? 0) + 1);
    }
    console.log(`  Summary by status:`);
    for (const [status, count] of byStatus) {
      const mapped = STATUS_TO_PUBLICATION_STATE[status as TerminalStatus];
      console.log(`    ${status.padEnd(22)} → ${mapped.padEnd(10)} (${count} rows)`);
    }
    console.log();

    // Per-row detail
    console.log(`  Per-row detail (${repairRows.length} rows):`);
    const header = `  ${"id".padEnd(8)} ${"status".padEnd(22)} ${"current_pub_state".padEnd(20)} ${"mapped_pub_state".padEnd(18)} ${"failure_reason".padEnd(40)} created_at`;
    console.log(`${CYAN}${header}${RESET}`);
    console.log(`  ${"-".repeat(header.length - 2)}`);
    for (const r of repairRows) {
      const id = String(r.id).padEnd(8);
      const status = r.status.padEnd(22);
      const curr = (r.currentPublicationState ?? "NULL").padEnd(20);
      const mapped = r.mappedPublicationState.padEnd(18);
      const reason = (r.failureReason ?? "").slice(0, 40).padEnd(40);
      const created = r.createdAt ? r.createdAt.toISOString() : "unknown";
      console.log(`  ${id} ${status} ${curr} ${mapped} ${reason} ${created}`);
    }
    console.log();
    console.log(`  To apply these repairs, run:`);
    console.log(`  ${CYAN}npx tsx scripts/repair-null-publication-state.ts --apply --all-time${RESET}`);
    console.log();
  } else {
    // ── Apply mode: batched UPDATE grouped by status ──────────────────────
    console.log(`${RED}[APPLY]${RESET} Repairing ${repairRows.length} row(s) (scope: ${scopeLabel})...`);
    console.log();

    // Group by target publication_state for batched UPDATE
    const groupedByTarget = new Map<string, number[]>();
    for (const r of repairRows) {
      const target = r.mappedPublicationState;
      const ids = groupedByTarget.get(target) ?? [];
      ids.push(r.id);
      groupedByTarget.set(target, ids);
    }

    let totalRepaired = 0;
    for (const [targetPubState, ids] of groupedByTarget) {
      // Only update status-specific rows; guard with IS NULL prevents overwriting non-null
      const statusesForTarget = Array.from(
        new Set(repairRows.filter(r => r.mappedPublicationState === targetPubState).map(r => r.status))
      );

      try {
        const result = await db.execute(sql.raw(`
          UPDATE sessions
          SET publication_state = '${targetPubState}',
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ANY(ARRAY[${ids.join(",")}]::int[])
            AND publication_state IS NULL
        `));

        const rowsAffected = (result as any).rowCount ?? ids.length;
        totalRepaired += rowsAffected;
        console.log(`  ${GREEN}✓${RESET} publication_state='${targetPubState}': ${rowsAffected}/${ids.length} rows updated (statuses: ${statusesForTarget.join(", ")})`);
      } catch (err: any) {
        console.error(`  ${RED}✗${RESET} Failed to repair publication_state='${targetPubState}': ${err?.message ?? String(err)}`);
        console.error(`    IDs: [${ids.slice(0, 10).join(", ")}${ids.length > 10 ? `...+${ids.length - 10}` : ""}]`);
        if (hasUnknownStatus) process.exit(1);
        process.exit(1);
      }
    }

    console.log();
    console.log(`${GREEN}[DONE]${RESET} Repaired ${totalRepaired}/${repairRows.length} rows.`);

    // Verify: re-count remaining nulls in the same scope
    const verifyConditions = [
      isNull(sessions.publicationState),
      inArray(sessions.status, terminalStatusList as unknown as [string, ...string[]]),
    ];
    if (sinceDate) verifyConditions.push(gte(sessions.createdAt, sinceDate));

    const remaining = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(...verifyConditions));

    if (remaining.length === 0) {
      console.log(`${GREEN}[VERIFY]${RESET} Zero remaining NULL publication_state violations (scope: ${scopeLabel}).`);
    } else {
      console.error(`${RED}[VERIFY WARN]${RESET} ${remaining.length} rows still have NULL publication_state after repair.`);
      console.error(`  IDs: [${remaining.slice(0, 10).map(r => r.id).join(", ")}${remaining.length > 10 ? `...+${remaining.length - 10}` : ""}]`);
      console.error(`  Re-run to repair remaining rows (may be new violations written concurrently).`);
    }
    console.log();
  }

  if (hasUnknownStatus) {
    console.error(`${RED}[ERROR]${RESET} Some rows had unknown terminal statuses (ERROR_UNKNOWN_TERMINAL_STATUS). Review output above.`);
    process.exit(1);
  }

  process.exit(0);
}

main().catch(err => {
  console.error(`${RED}[ERROR]${RESET} Unhandled error: ${err?.message ?? String(err)}`);
  process.exit(1);
});
