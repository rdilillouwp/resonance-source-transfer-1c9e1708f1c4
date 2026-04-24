import { db } from "../../server/db";
import { sessions } from "@shared/schema";
import { inArray } from "drizzle-orm";

async function main() {
  const ids = [10994, 10996, 10997, 10998, 10999, 11000, 11001, 11002, 11003, 11004, 11005, 11006];
  const rows = await db.select().from(sessions).where(inArray(sessions.id, ids));
  for (const r of rows) {
    const ai = (r.adaptiveIntelligence ?? {}) as any;
    console.log(`\n=== session ${r.id} ===`);
    console.log("status:", r.status);
    console.log("createdAt:", r.createdAt);
    console.log("updatedAt:", r.updatedAt);
    console.log("publicationState (col):", r.publicationState);
    console.log("publicationReasonCode (col):", r.publicationReasonCode);
    console.log("phaseRoute len:", Array.isArray(r.phaseRoute) ? r.phaseRoute.length : null);
    console.log("input:", String(r.input).slice(0, 80));
    console.log("ai.deliveryState:", ai.deliveryState);
    console.log("ai.publicationState:", ai.publicationState);
    console.log("ai.publicationReasonCode:", ai.publicationReasonCode);
    console.log("ai.terminalAssessment:", ai.terminalAssessment ?? ai.terminalClass);
    console.log("ai.finalPublicAnswerSource:", ai.finalPublicAnswerSource ?? ai.finalAnswerSource);
    console.log("ai.isHardWithheld:", ai.isHardWithheld);
    console.log("ai.failureReason:", ai.failureReason ?? ai.failure ?? ai.errorMessage ?? null);
    console.log("ai.routeProfile:", ai.routeProfile);
    console.log("ai.certificationTier:", ai.certificationTier);
  }
  process.exit(0);
}
main().catch(e => { console.error("FATAL", e); process.exit(1); });
