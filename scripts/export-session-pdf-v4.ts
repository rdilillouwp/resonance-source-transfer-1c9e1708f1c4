import { renderSessionAsPdf } from "../server/lib/artifact-quality/render-session-pdf";
import { storage } from "../server/storage";
import { writeFileSync, mkdirSync } from "fs";

const sessionId = Number(process.argv[2] || "31221");

(async () => {
  const session = await storage.getSession(sessionId);
  if (!session) { console.error("Session not found:", sessionId); process.exit(1); }
  const ai = (session.adaptiveIntelligence as Record<string, any>) || {};
  const to = ai.terminalOutcome as Record<string, any> | undefined;
  const protocolOutput: string =
    (typeof to?.finalAnswer === "string" && to.finalAnswer.length > 30 ? to.finalAnswer
      : typeof ai.finalPublicAnswer === "string" && ai.finalPublicAnswer.length > 30 ? ai.finalPublicAnswer
      : typeof session.synthesizedOutput === "string" ? session.synthesizedOutput : "") || "";
  const logs = await storage.getAuditLogs(sessionId);
  const phaseExecs = await storage.getPhaseExecutions(sessionId);
  const lastExec = phaseExecs.length
    ? phaseExecs.reduce((a, b) => new Date(a.updatedAt) > new Date(b.updatedAt) ? a : b)
    : null;
  const buf = await renderSessionAsPdf({
    sessionId,
    question: logs.find(l => l.action === "session_input")?.prompt || "",
    protocolOutput,
    standardOutput: (session.standardOutput as string | null) || null,
    publicationState: (session.publicationState as string | null) || session.status || "unknown",
    status: session.status,
    routeProfile: (ai.routeProfile as string | null) ?? (session.routeProfile as string | null) ?? null,
    phasesCompleted: phaseExecs.filter(p => p.status === "passed" && !p.phaseId.startsWith("_")).length,
    phasesTotal: (session.phaseRoute as string[] | null)?.filter((id: string) => !id.startsWith("_")).length ?? phaseExecs.filter(p => !p.phaseId.startsWith("_")).length,
    totalRetries: phaseExecs.reduce((s, p) => s + p.retries, 0),
    durationSec: lastExec ? Math.round((new Date(lastExec.updatedAt).getTime() - new Date(session.createdAt).getTime()) / 1000) : 0,
    createdAt: new Date(session.createdAt),
    confidenceScore: typeof ai.confidenceScore === "number" ? ai.confidenceScore : null,
  });
  mkdirSync(".local/downloads", { recursive: true });
  const out = `.local/downloads/ethics-probe-session-${sessionId}-final.pdf`;
  writeFileSync(out, buf);
  console.log(`PDF written: ${out} (${buf.length} bytes)`);
  process.exit(0);
})().catch(e => { console.error("Fatal:", e); process.exit(1); });
