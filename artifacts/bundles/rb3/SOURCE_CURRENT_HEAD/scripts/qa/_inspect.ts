import { db } from "../../server/db";
import { sessions } from "@shared/schema";
import { eq } from "drizzle-orm";

const id = Number(process.argv[2]);
const [r] = await db.select().from(sessions).where(eq(sessions.id, id));
if (!r) { console.log("no row"); process.exit(0); }

type SessionRow = typeof sessions.$inferSelect;
const fields = [
  'id','status','publicationState','publicationReasonCode',
  'publicResponse','publicOutcome','protocolOutput','standardOutput',
  'validationResult','certificationTier',
  'terminalStateLocked','terminalStateLockedAt','terminalOutcomeKind','terminalOutcomeKey',
  'phaseRoute','knowledgeGapReason','knowledgeGapNote','knowledgeGapVisible',
] as const satisfies readonly (keyof SessionRow)[];

for (const f of fields) {
  const v = r[f];
  if (v === undefined || v === null) { console.log(`${f}: ${v}`); continue; }
  if (typeof v === 'string') console.log(`${f}: [${v.length}] ${v.slice(0,500).replace(/\n/g,' / ')}`);
  else if (typeof v === 'object') console.log(`${f}:`, JSON.stringify(v).slice(0,800));
  else console.log(`${f}:`, v);
}
process.exit(0);
