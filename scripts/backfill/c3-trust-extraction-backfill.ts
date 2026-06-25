/**
 * C-3 Trust-Extraction Backfill
 *
 * Bug C-3: When trust-signal extraction threw inside applyFinalizationGate, the catch
 * block set extractionFailed=true but NOT trustDegraded=true. Downstream, the
 * extractionFailed non-substantive branch incorrectly wrote finalStatus="certified"
 * instead of finalStatus="degraded". Combined with outputStatus="withheld", this
 * produced a forbidden tuple (certified + withheld) — assertCanonicalPublicationStateTuple
 * would catch it and hard-throw, but any session that slipped through before that guard
 * was in force ends up with a lying certified badge.
 *
 * Detection: sessions where final_status='certified' AND output_status='withheld'.
 * This combination is structurally impossible for correct sessions:
 *   - certified requires output_status ∈ {delivered, null}
 *   - withheld is a non-delivery state
 * Any row with this combination was produced by C-3 (or an earlier related bug).
 *
 * Forward fix: demote final_status → 'degraded', publication_state → 'advisory'.
 * Reverse: restore final_status → 'certified' (only safe if you are certain the
 *          original certified status was correct — in practice these rows should
 *          remain degraded/advisory since they were never verifiably trust-clean).
 *
 * Usage:
 *   npx tsx scripts/backfill/c3-trust-extraction-backfill.ts          # forward
 *   npx tsx scripts/backfill/c3-trust-extraction-backfill.ts --dry-run # preview only
 *   npx tsx scripts/backfill/c3-trust-extraction-backfill.ts --reverse  # reverse
 */

import { db } from "../../server/db";
import { sessions, auditLogs } from "../../shared/schema";
import { sql, and, eq } from "drizzle-orm";

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const REVERSE = args.includes("--reverse");

const BACKFILL_MARKER = "c3_trust_extraction_backfill";

async function countAffected(): Promise<number> {
  const rows = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.finalStatus as any, "certified"),
        eq(sessions.outputStatus as any, "withheld"),
      ),
    );
  return rows.length;
}

async function countReversible(): Promise<number> {
  const rows = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      sql`
        (adaptive_intelligence->>'${sql.raw(BACKFILL_MARKER)}')::boolean IS TRUE
        AND final_status = 'degraded'
        AND output_status = 'withheld'
      `,
    );
  return rows.length;
}

async function runForward(): Promise<void> {
  const affected = await countAffected();
  console.log(`[C3-BACKFILL] Found ${affected} session(s) with certified+withheld (C-3 pattern).`);

  if (affected === 0) {
    console.log("[C3-BACKFILL] Nothing to do. Exiting.");
    return;
  }

  if (DRY_RUN) {
    console.log("[C3-BACKFILL][DRY-RUN] Would demote these sessions to degraded/withheld/advisory.");

    const rows = await db
      .select({ id: sessions.id, status: sessions.status })
      .from(sessions)
      .where(
        and(
          eq(sessions.finalStatus as any, "certified"),
          eq(sessions.outputStatus as any, "withheld"),
        ),
      );
    for (const r of rows) {
      console.log(`  session ${r.id} (status=${r.status})`);
    }
    return;
  }

  const affectedRows = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.finalStatus as any, "certified"),
        eq(sessions.outputStatus as any, "withheld"),
      ),
    );

  const result = await db.execute(sql`
    UPDATE sessions
    SET
      final_status = 'degraded',
      publication_state = 'advisory',
      adaptive_intelligence = jsonb_set(
        COALESCE(adaptive_intelligence, '{}'),
        '{${sql.raw(BACKFILL_MARKER)}}',
        'true'::jsonb
      )
    WHERE
      final_status = 'certified'
      AND output_status = 'withheld'
  `);

  const updated = (result as unknown as { rowCount: number }).rowCount ?? 0;
  console.log(`[C3-BACKFILL][FORWARD] Updated ${updated} session(s): certified+withheld → degraded+withheld+advisory.`);

  if (updated > 0) {
    const now = new Date().toISOString();
    for (const row of affectedRows) {
      try {
        await db.insert(auditLogs).values({
          sessionId: row.id,
          action: "c3_trust_extraction_backfill",
          details: {
            backfillVersion: "forward",
            fromFinalStatus: "certified",
            toFinalStatus: "degraded",
            fromPublicationState: "certified",
            toPublicationState: "advisory",
            bug: "C-3",
            reason: "trust_extraction_failed_certified_badge_incorrect",
            backfilledAt: now,
          },
        });
      } catch (auditErr) {
        console.warn(`[C3-BACKFILL] Audit log write failed for session ${row.id}:`, auditErr);
      }
    }
    console.log(`[C3-BACKFILL][FORWARD] Wrote audit log entries for ${affectedRows.length} session(s).`);
  }
}

async function runReverse(): Promise<void> {
  const reversible = await countReversible();
  console.log(`[C3-BACKFILL][REVERSE] Found ${reversible} session(s) with backfill marker.`);

  if (reversible === 0) {
    console.log("[C3-BACKFILL][REVERSE] Nothing to reverse. Exiting.");
    return;
  }

  if (DRY_RUN) {
    console.log("[C3-BACKFILL][REVERSE][DRY-RUN] Would restore final_status to 'certified'.");
    console.log(
      "WARNING: Reversing C-3 restores a KNOWN-INCORRECT certified badge. " +
      "Only reverse if you have a specific recovery reason and intend to re-finalize these sessions."
    );
    return;
  }

  console.warn(
    "[C3-BACKFILL][REVERSE] WARNING: Restoring certified+withheld — " +
    "this was a KNOWN BUG state. These sessions should be re-finalized, not left as certified.",
  );

  const reversibleRows = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      sql`
        (adaptive_intelligence->>'${sql.raw(BACKFILL_MARKER)}')::boolean IS TRUE
        AND final_status = 'degraded'
        AND output_status = 'withheld'
      `,
    );

  const result = await db.execute(sql`
    UPDATE sessions
    SET
      final_status = 'certified',
      publication_state = 'certified',
      adaptive_intelligence = adaptive_intelligence - '${sql.raw(BACKFILL_MARKER)}'
    WHERE
      (adaptive_intelligence->>'${sql.raw(BACKFILL_MARKER)}')::boolean IS TRUE
      AND final_status = 'degraded'
      AND output_status = 'withheld'
  `);

  const updated = (result as unknown as { rowCount: number }).rowCount ?? 0;
  console.log(`[C3-BACKFILL][REVERSE] Restored ${updated} session(s).`);

  if (updated > 0) {
    const now = new Date().toISOString();
    for (const row of reversibleRows) {
      try {
        await db.insert(auditLogs).values({
          sessionId: row.id,
          action: "c3_trust_extraction_backfill_reverse",
          details: {
            backfillVersion: "reverse",
            fromFinalStatus: "degraded",
            toFinalStatus: "certified",
            fromPublicationState: "advisory",
            toPublicationState: "certified",
            bug: "C-3",
            reason: "compensating_reverse_of_forward_backfill",
            reversedAt: now,
            warning: "session_restored_to_known_incorrect_state_must_re_finalize",
          },
        });
      } catch (auditErr) {
        console.warn(`[C3-BACKFILL][REVERSE] Audit log write failed for session ${row.id}:`, auditErr);
      }
    }
    console.log(`[C3-BACKFILL][REVERSE] Wrote audit log entries for ${reversibleRows.length} session(s).`);
  }
}

async function main(): Promise<void> {
  console.log(`[C3-BACKFILL] mode=${REVERSE ? "reverse" : "forward"} dry_run=${DRY_RUN}`);

  try {
    if (REVERSE) {
      await runReverse();
    } else {
      await runForward();
    }
    console.log("[C3-BACKFILL] Done.");
  } catch (err) {
    console.error("[C3-BACKFILL] Error:", err);
    process.exit(1);
  }
}

main();
