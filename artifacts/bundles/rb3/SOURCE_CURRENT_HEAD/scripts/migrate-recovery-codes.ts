/**
 * Migration: rehash any plain-text TOTP recovery codes still stored in the
 * accounts table.
 *
 * Background: recovery codes were originally stored as 8-char uppercase hex
 * strings (e.g. "A1B2C3D4"). A later update began hashing them with SHA-256
 * before storage, producing 64-char lowercase hex strings. Accounts created
 * before hashing was introduced still hold the original plain-text codes.
 *
 * This script detects plain-text codes by their format (/^[0-9A-F]{8}$/)
 * and rehashes them in place using the same formula as hashRecoveryCode().
 * Codes already in 64-char lowercase hex format are left untouched. Codes
 * that match neither format are removed and logged as warnings.
 *
 * Idempotent: running twice produces zero modifications on the second run.
 *
 * Usage:
 *   npx tsx scripts/migrate-recovery-codes.ts
 */

import { db } from "../server/db";
import { accounts } from "../shared/schema";
import { hashRecoveryCode } from "../server/lib/auth/recovery-codes";
import { isNotNull, eq } from "drizzle-orm";

const PLAIN_TEXT_RE = /^[0-9A-F]{8}$/;
const HASHED_RE = /^[0-9a-f]{64}$/;

const BATCH_SIZE = 100;

async function main(): Promise<void> {
  console.log("[migrate-recovery-codes] Starting migration…");

  let totalScanned = 0;
  let totalModified = 0;
  let totalRehashed = 0;
  let totalRemoved = 0;

  let offset = 0;

  while (true) {
    const rows = await db
      .select({ id: accounts.id, recoveryCodes: accounts.recoveryCodes })
      .from(accounts)
      .where(isNotNull(accounts.recoveryCodes))
      .limit(BATCH_SIZE)
      .offset(offset);

    if (rows.length === 0) break;

    for (const row of rows) {
      totalScanned++;

      const codes: unknown = row.recoveryCodes;
      if (!Array.isArray(codes) || codes.length === 0) continue;

      let changed = false;
      let rehashed = 0;
      let removed = 0;
      const updatedCodes: string[] = [];

      for (const code of codes) {
        if (typeof code !== "string") {
          console.warn(`[migrate-recovery-codes] account_id=${row.id}: non-string entry removed (type=${typeof code})`);
          removed++;
          changed = true;
          continue;
        }
        if (HASHED_RE.test(code)) {
          updatedCodes.push(code);
        } else if (PLAIN_TEXT_RE.test(code)) {
          updatedCodes.push(hashRecoveryCode(code));
          rehashed++;
          changed = true;
        } else {
          console.warn(`[migrate-recovery-codes] account_id=${row.id}: malformed code removed (len=${code.length}, value=${code.slice(0, 8)}…)`);
          removed++;
          changed = true;
        }
      }

      if (changed) {
        await db
          .update(accounts)
          .set({ recoveryCodes: updatedCodes })
          .where(eq(accounts.id, row.id));

        console.log(
          `[migrate-recovery-codes] account_id=${row.id}: rehashed=${rehashed} removed=${removed}`,
        );
        totalModified++;
        totalRehashed += rehashed;
        totalRemoved += removed;
      }
    }

    offset += BATCH_SIZE;
    if (rows.length < BATCH_SIZE) break;
  }

  console.log(
    `[migrate-recovery-codes] Done. scanned=${totalScanned} modified=${totalModified} rehashed=${totalRehashed} removed=${totalRemoved}`,
  );

  if (totalModified === 0) {
    console.log("[migrate-recovery-codes] No plain-text codes found — database is clean.");
  }
}

main().catch((err) => {
  console.error("[migrate-recovery-codes] Fatal error:", err);
  process.exit(1);
});
