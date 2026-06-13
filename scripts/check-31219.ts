import { db } from "../server/db";
import { sessions } from "../shared/schema";
import { eq } from "drizzle-orm";
async function main() {
  const rows = await db.select({ id: sessions.id, status: sessions.status, publicationState: sessions.publicationState, routeFamily: sessions.routeFamily, routeProfile: sessions.routeProfile, adaptiveIntelligence: sessions.adaptiveIntelligence, phaseRoute: sessions.phaseRoute, synthesizedOutput: sessions.synthesizedOutput }).from(sessions).where(eq(sessions.id, 31219)).limit(1);
  const r = rows[0];
  const ai = r?.adaptiveIntelligence as any;
  console.log("status:", r?.status);
  console.log("pub:", r?.publicationState);
  console.log("routeFamily (col):", r?.routeFamily);
  console.log("lockedRouteFamily:", ai?.lockedRouteFamily);
  console.log("lockedRouteFamilyFallback:", ai?.lockedRouteFamilyFallback);
  console.log("phaseRoute:", r?.phaseRoute);
  console.log("phaseCount:", (r?.phaseRoute as any)?.length);
  console.log("\n--- OUTPUT (first 1000) ---\n", (r?.synthesizedOutput ?? "").slice(0, 1000));
  process.exit(0);
}
main().catch(e => { console.error(e.message); process.exit(1); });
