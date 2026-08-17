import { db } from "../../server/db";
import { sessions } from "../../shared/schema";
import { eq } from "drizzle-orm";
import fs from "node:fs";

const SESSION_ID = Number(process.env.SESSION_ID);
const OUT = process.env.OUT ?? `.local/qa/_check-session-${SESSION_ID}.json`;
const PROMPT = process.env.PROMPT ?? "";
const LABEL = process.env.LABEL ?? `session-${SESSION_ID}`;
const BASE = process.env.QA_BASE_URL ?? "http://127.0.0.1:5000";

const TERMINAL = new Set([
  "completed", "completed_with_errors", "hardlocked", "hardlocked_reviewable",
  "knowledge_gap", "cancelled", "failed",
]);

async function main() {
  if (!SESSION_ID) { console.error("SESSION_ID required"); process.exit(1); }
  for (let i = 0; i < 30; i++) {
    const [s] = await db.select().from(sessions).where(eq(sessions.id, SESSION_ID));
    if (!s) { console.log("no session"); return; }
    console.log(`[t+${i*5}s] status=${s.status} pubState=${s.publicationState}`);
    if (TERMINAL.has(s.status as string)) {
      const view = await fetch(`${BASE}/api/public/view/${s.viewToken}`);
      const viewJson = await view.json() as any;
      const status = await fetch(`${BASE}/api/public/status/${s.id}`);
      const statusJson = await status.json() as any;
      console.log("\n=== DB ===");
      console.log("status:", s.status);
      console.log("publicationState:", s.publicationState);
      console.log("publicationReasonCode:", s.publicationReasonCode);
      console.log("\n=== /view ===");
      console.log("publicationState:", viewJson.publicationState);
      console.log("publicationReasonCode:", viewJson.publicationReasonCode);
      console.log("publicOutcomeKind:", viewJson.publicOutcome?.kind);
      console.log("publicOutcomeTitle:", viewJson.publicOutcome?.title);
      console.log("\n=== /status ===");
      console.log("status:", statusJson.status);
      console.log("publicState:", statusJson.publicState);
      console.log("\n=== CROSS-SURFACE ===");
      const ok = viewJson.publicationState === statusJson.publicState;
      console.log("V2 invariant /view.publicationState === /status.publicState:", ok);
      fs.writeFileSync(OUT, JSON.stringify({
        label: LABEL,
        prompt: PROMPT,
        sessionId: s.id,
        status: s.status,
        publicationState_db: s.publicationState,
        publicationReasonCode_db: s.publicationReasonCode,
        publicationState_view: viewJson.publicationState,
        publicationReasonCode_view: viewJson.publicationReasonCode,
        publicState_status: statusJson.publicState,
        publicOutcomeKind: viewJson.publicOutcome?.kind,
        publicOutcomeTitle: viewJson.publicOutcome?.title,
        publicResponseTitle: viewJson.publicResponse?.title ?? null,
        publicResponseSummary: viewJson.publicResponse?.summary ?? null,
        standardOutput: viewJson.standardOutput?.body ?? viewJson.standardOutput ?? null,
        protocolOutput: viewJson.protocolOutput?.body ?? viewJson.protocolOutput ?? null,
        crossSurfaceOk: ok,
      }, null, 2));
      console.log("wrote", OUT);
      return;
    }
    await new Promise(r => setTimeout(r, 5000));
  }
  console.log("TIMEOUT");
}
main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
