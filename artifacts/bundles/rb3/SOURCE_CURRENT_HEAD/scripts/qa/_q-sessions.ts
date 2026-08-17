import { db } from "../../server/db";
import { sessions } from "../../shared/schema";
import { inArray } from "drizzle-orm";
async function main() {
  const ids = (process.env.IDS ?? "").split(",").map(Number).filter(n => !isNaN(n));
  const rows = await db.select({
    id: sessions.id,
    status: sessions.status,
    publicationState: sessions.publicationState,
    publicationReasonCode: sessions.publicationReasonCode,
  }).from(sessions).where(inArray(sessions.id, ids));
  console.log(JSON.stringify(rows, null, 2));
  process.exit(0);
}
main();
