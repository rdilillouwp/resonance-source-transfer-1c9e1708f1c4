import { renderSessionAsPdf } from "../server/lib/artifact-quality/render-session-pdf";
import { storage } from "../server/storage";
import { getCanonicalFinalAnswer } from "../shared/v2-output-authority";
import { writeFileSync, mkdirSync } from "fs";

const sessionId = Number(process.argv[2] || "31219");

(async () => {
  const session = await storage.getSession(sessionId);
  if (!session) { console.error("Session not found:", sessionId); process.exit(1); }
  const ai = (session.adaptiveIntelligence as Record<string, any>) || {};
  // Use the same canonical resolver as the web view so the PDF answer is always
  // consistent with what the user sees in the UI. The old `to.finalAnswer.length > 30`
  // and `ai.finalPublicAnswer.length > 30` heuristics diverged from the web view:
  //   - A session with a valid answer in the UI could export as blank (if the answer
  //     was stored in terminalOutcome.finalAnswer but finalPublicAnswer was short/absent)
  //   - Or vice versa: the PDF could show synthesizedOutput even when the UI withheld it.
  // getCanonicalFinalAnswer respects V2 envelope authority, V1 mirror, and the
  // FORCE_V1_FALLBACK flag — exactly as the web view does.
  const protocolOutput: string = getCanonicalFinalAnswer(ai) || "";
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
