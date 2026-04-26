import { db } from "../../server/db";
import { sessions } from "../../shared/schema";
import { gt, desc } from "drizzle-orm";
async function main() {
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const rows = await db.select().from(sessions).where(gt(sessions.createdAt, since)).orderBy(desc(sessions.id)).limit(40);
  for (const r of rows) {
    const prompt = (r as any).inputPrompt ?? (r as any).prompt ?? (r as any).originalPrompt ?? "";
    console.log(`${r.id} ${r.createdAt?.toISOString?.() ?? r.createdAt} status=${r.status} pub=${(r as any).publicationState} reason=${(r as any).publicationReasonCode}`);
    console.log(`   prompt: ${String(prompt).slice(0, 100)}`);
  }
  process.exit(0);
}
main();
