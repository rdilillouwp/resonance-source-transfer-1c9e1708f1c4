#!/usr/bin/env tsx
/**
 * Task #866 — Archive very old Gemini receipt bodies on finished sessions.
 *
 * Task #864 caps each newly persisted Gemini response body at 64 KiB so a
 * single audit row stays small. This script walks all finished sessions
 * older than a configurable age and replaces any still-raw Gemini bodies on
 * their phase audit rows with a small "archived" truncation marker. The
 * receipt itself remains intact and content-bound (the marker carries the
 * body's sha256, which equals the receipt's hex suffix), so the hash chain
 * is preserved. The verifier
 * (scripts/verify-gemini-receipts.ts) reports archived entries as
 * "archived_skipped" and does not fail the run.
 *
 * Usage:
 *
 *   npx tsx scripts/archive-gemini-receipt-bodies.ts [--age-days N] [--max-rows N] [--dry-run]
 *
 * Defaults:
 *   --age-days     PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS env var (or 30)
 *   --max-rows     unlimited
 *   --dry-run      false
 *
 * Exit code 0 on success; non-zero on error.
 */
import {
  archiveOldGeminiReceiptBodies,
  PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS,
} from "../server/lib/runtime/audit-logger";

interface Args {
  ageDays: number;
  maxRows: number | undefined;
  dryRun: boolean;
}

function parseArgs(argv: string[]): Args {
  const out: Args = {
    ageDays: PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS,
    maxRows: undefined,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") out.dryRun = true;
    else if (a === "--age-days") {
      const v = argv[++i];
      const n = Number(v);
      if (!Number.isFinite(n)) throw new Error(`--age-days requires a number (got ${v})`);
      out.ageDays = Math.floor(n);
    } else if (a === "--max-rows") {
      const v = argv[++i];
      const n = Number(v);
      if (!Number.isInteger(n) || n <= 0) {
        throw new Error(`--max-rows requires a positive integer (got ${v})`);
      }
      out.maxRows = n;
    } else if (a === "-h" || a === "--help") {
      console.log(
        "Usage: npx tsx scripts/archive-gemini-receipt-bodies.ts [--age-days N] [--max-rows N] [--dry-run]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  console.log(
    `# Archiving Gemini receipt bodies for finished sessions older than ${args.ageDays} day(s)` +
      (args.dryRun ? " [DRY RUN]" : "") +
      (args.maxRows ? ` (max-rows=${args.maxRows})` : ""),
  );
  const stats = await archiveOldGeminiReceiptBodies({
    ageDays: args.ageDays,
    dryRun: args.dryRun,
    maxRows: args.maxRows,
  });
  console.log(`# cutoff:           ${stats.cutoffIso}`);
  console.log(`# sessionsScanned:  ${stats.sessionsScanned}`);
  console.log(`# rowsScanned:      ${stats.rowsScanned}`);
  console.log(`# rowsUpdated:      ${stats.rowsUpdated}`);
  console.log(`# bodiesArchived:   ${stats.bodiesArchived}`);
  console.log(`# bytesReclaimed:   ${stats.bytesReclaimed}`);
  console.log(`# dryRun:           ${stats.dryRun}`);
  process.exit(0);
}

main().catch(err => {
  console.error(
    "archive-gemini-receipt-bodies failed:",
    err instanceof Error ? err.stack ?? err.message : String(err),
  );
  process.exit(2);
});
