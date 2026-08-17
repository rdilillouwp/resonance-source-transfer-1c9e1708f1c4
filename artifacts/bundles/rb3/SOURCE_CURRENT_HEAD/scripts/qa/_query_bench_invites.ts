import { db } from "../../server/db";
import { inviteCodes } from "../../shared/schema";
import { like } from "drizzle-orm";

async function main() {
  const results = await db.select().from(inviteCodes).where(like(inviteCodes.code, 'BENCH-%'));
  console.log(JSON.stringify(results, null, 2));
}

main().then(() => process.exit(0)).catch(err => {
  console.error(err);
  process.exit(1);
});
