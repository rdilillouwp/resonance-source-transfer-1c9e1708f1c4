import { db } from "../../server/db";
import { auditLogs } from "@shared/schema";
import { eq, asc } from "drizzle-orm";

const sid = Number(process.argv[2]);
const logs = await db
  .select()
  .from(auditLogs)
  .where(eq(auditLogs.sessionId, sid))
  .orderBy(asc(auditLogs.id));

console.log(`# session ${sid}: ${logs.length} audit logs`);
for (const l of logs) {
  let det = "";
  try {
    det = typeof l.details === "string" ? l.details : JSON.stringify(l.details);
  } catch { /* */ }
  if (det && det.length > 800) det = det.slice(0, 800) + "…";
  const out = (l.output ?? "").slice(0, 200).replace(/\n/g, " / ");
  const phase = l.phaseId ? " " + l.phaseId : "";
  const outPart = out ? ` out=${out}` : "";
  const detPart = det && det !== "{}" && det !== "null" ? ` details=${det}` : "";
  console.log(`[${l.id}] ${l.action}${phase}${outPart}${detPart}`);
}
process.exit(0);
