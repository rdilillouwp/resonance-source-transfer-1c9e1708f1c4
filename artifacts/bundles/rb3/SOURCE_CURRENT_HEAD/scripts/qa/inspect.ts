/**
 * Read-only DB dump for the Final Live Experience suite session ids. Useful
 * for diff inspection while writing the report.
 *
 * Usage:
 *   npx tsx scripts/qa/inspect.ts                 # default suite session ids
 *   QA_INSPECT_IDS=10994,10996 npx tsx scripts/qa/inspect.ts
 */
import { db } from "../../server/db";
import { sessions } from "@shared/schema";
import { inArray } from "drizzle-orm";
import type { AdaptiveIntelligence } from "./_lib";

const DEFAULT_SUITE_IDS = [
  10994, 10996, 10997, 10998, 10999, 11000, 11001, 11002, 11003, 11004, 11005, 11006,
];

function parseIds(): number[] {
  const env = process.env.QA_INSPECT_IDS;
  if (!env) return DEFAULT_SUITE_IDS;
  return env
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
}

async function main(): Promise<void> {
  const ids = parseIds();
  const rows = await db.select().from(sessions).where(inArray(sessions.id, ids));
  for (const row of rows) {
    const ai = (row.adaptiveIntelligence ?? {}) as AdaptiveIntelligence;
    const phaseRouteLength = Array.isArray(row.phaseRoute) ? row.phaseRoute.length : null;
    console.log(`\n=== session ${row.id} ===`);
    console.log("status:", row.status);
    console.log("createdAt:", row.createdAt);
    console.log("updatedAt:", row.updatedAt);
    console.log("publicationState (col):", row.publicationState);
    console.log("publicationReasonCode (col):", row.publicationReasonCode);
    console.log("phaseRoute len:", phaseRouteLength);
    console.log("input:", String(row.input).slice(0, 80));
    console.log("ai.deliveryState:", ai.deliveryState);
    console.log("ai.publicationState:", ai.publicationState);
    console.log("ai.publicationReasonCode:", ai.publicationReasonCode);
    console.log("ai.terminalAssessment:", ai.terminalAssessment ?? ai.terminalClass);
    console.log("ai.finalPublicAnswerSource:", ai.finalPublicAnswerSource ?? ai.finalAnswerSource);
    console.log("ai.isHardWithheld:", ai.isHardWithheld);
    console.log("ai.failureReason:", ai.failureReason);
    console.log("ai.routeProfile:", ai.routeProfile);
    console.log("ai.certificationTier:", ai.certificationTier);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("FATAL", err);
  process.exit(1);
});
