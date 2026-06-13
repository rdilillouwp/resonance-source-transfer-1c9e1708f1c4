import { db } from "../server/db";
import { sessions } from "../shared/schema";
import { eq } from "drizzle-orm";

async function main() {
  const rows = await db.select({ id: sessions.id, adaptiveIntelligence: sessions.adaptiveIntelligence }).from(sessions).where(eq(sessions.id, 31218)).limit(1);
  const ai = rows[0]?.adaptiveIntelligence as Record<string,any> | null;
  if (!ai) { console.log("no row"); process.exit(0); }
  console.log("lockedRouteFamily:", ai.lockedRouteFamily);
  console.log("lockedRouteFamilyFallback:", ai.lockedRouteFamilyFallback);
  console.log("lockedRouteFamilyConfidence:", ai.lockedRouteFamilyConfidence);
  console.log("lockedRouteFamilySignals:", ai.lockedRouteFamilySignals);
  process.exit(0);
}
main().catch(e => { console.error(e.message); process.exit(1); });
