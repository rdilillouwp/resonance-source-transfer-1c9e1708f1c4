import { db } from "../../server/db";
import { inviteCodes as invites } from "../../shared/schema";
import { eq } from "drizzle-orm";
const code = process.argv[2] ?? "QA7-YVQPMI";
const [r] = await db.select().from(invites).where(eq(invites.code, code));
console.log(JSON.stringify(r, null, 2));
process.exit(0);
