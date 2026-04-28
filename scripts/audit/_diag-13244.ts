import { db } from "../../server/db.js";
import { sessions } from "../../shared/schema.js";
import { eq } from "drizzle-orm";
(async () => {
  const rows = await db.select().from(sessions).where(eq(sessions.id, 13244));
  const r: any = rows[0];
  if (!r) { console.log("NOT FOUND"); process.exit(0); }
  const ai: any = r.adaptiveIntelligence || {};
  console.log("=== sessions row 13244 ===");
  console.log("status:", r.status);
  console.log("finalStatus:", r.finalStatus);
  console.log("createdAt:", r.createdAt?.toISOString?.());
  console.log("updatedAt:", r.updatedAt?.toISOString?.());
  console.log("synthesizedOutputLen:", (r.synthesizedOutput ?? "").length);
  console.log("currentPhaseIndex:", r.currentPhaseIndex);
  console.log("currentPhase:", r.currentPhase);
  console.log("--- adaptiveIntelligence keys ---");
  console.log(Object.keys(ai));
  console.log("ai.deliveryState:", ai.deliveryState);
  console.log("ai.completedCount:", ai.completedCount);
  console.log("ai.totalPhases:", ai.totalPhases);
  console.log("ai.lastHeartbeatAt:", ai.lastHeartbeatAt);
  console.log("ai.lastPhaseProgressAt:", ai.lastPhaseProgressAt);
  console.log("ai.startedAt:", ai.startedAt);
  console.log("ai.lastUpdate:", ai.lastUpdate);
  console.log("ai.watchdog:", JSON.stringify(ai.watchdog));
  console.log("ai.terminalReason:", ai.terminalReason);
  console.log("ai.degradationReason:", ai.degradationReason);
  console.log("ai.heartbeat:", JSON.stringify(ai.heartbeat));
  console.log("ai.progress:", JSON.stringify(ai.progress));
  console.log("ai.pipeline:", ai.pipeline);
  const phases = r.phases;
  if (Array.isArray(phases)) {
    console.log("--- phases (count=" + phases.length + ") ---");
    for (const p of phases) {
      console.log(`phase ${p.phaseIndex ?? p.index}: id=${p.phaseId ?? p.id} status=${p.status} startedAt=${p.startedAt} completedAt=${p.completedAt}`);
    }
  } else if (phases) {
    console.log("phases (typeof=" + typeof phases + "):", JSON.stringify(phases).slice(0, 800));
  }
  console.log("--- now ---");
  console.log("now:", new Date().toISOString());
  process.exit(0);
})();
