import { createHash } from "crypto";
import { storage } from "../storage";
import { PATENT_NOTICE_FULL } from "@shared/constants";

export interface CertificateData {
  sessionId: number;
  document: string;
  generatedAt: string;
}

export async function generateCertificate(sessionId: number): Promise<CertificateData> {
  const session = await storage.getSession(sessionId);
  if (!session) throw new Error("Session not found");

  const logs = await storage.getAuditLogs(sessionId);

  interface PhaseAuditDetails { phaseId?: string; [key: string]: unknown; }
  const phase24Log = logs.find(l => l.action === "phase_passed" && (l.details as PhaseAuditDetails | undefined)?.phaseId === "phase_24");
  const phase21LegacyLog = !phase24Log ? logs.find(l => l.action === "phase_passed" && (l.details as PhaseAuditDetails | undefined)?.phaseId === "phase_21") : null;
  const finalPhaseLog = phase24Log || phase21LegacyLog;
  const certifiedOutput = finalPhaseLog?.output?.slice(0, 3000) ?? "[Certified output not yet available — session may still be processing]";

  const extractions = await storage.getSymbolExtractionsBySession(sessionId);

  const inputLog = logs.find(l => l.action === "phase_started");
  const inputRef = inputLog ? createHash("sha256").update(inputLog.prompt ?? session.id.toString()).digest("hex").slice(0, 16).toUpperCase() : "UNAVAILABLE";

  interface SelfCorrectionAuditDetails {
    auto_corrected?: boolean;
    execution_path?: string;
    recovery_reason?: string | null;
    inferred_task_type?: { categoryId: string; typeId: string } | null;
    recoverability_score?: number | null;
    missing_elements?: string[];
    scaffold_generated?: boolean;
    scaffold_content?: string | null;
    original_input_preserved?: string | null;
  }
  const selfCorrectionLog = logs.find(l => l.action === "self_correction");
  const scDetails = selfCorrectionLog?.details as SelfCorrectionAuditDetails | undefined;
  const wasAutoCorrected = scDetails?.auto_corrected === true;

  const generatedAt = new Date().toISOString();
  const sessionDate = session.createdAt.toISOString().split("T")[0];

  const symbolSummary = extractions.length > 0
    ? extractions.map(e =>
        `  ${e.lens.toUpperCase().padEnd(12)} → ${e.symbols.slice(0, 6).join(", ")}`
      ).join("\n")
    : "  No symbol data available. Run a full analysis session to populate.";

  const certLabel = wasAutoCorrected
    ? "CERTIFIED — AUTO-CORRECTED"
    : "CERTIFIED IP RECORD";

  const document = [
    "═══════════════════════════════════════════════════════════",
    `            ${certLabel}`,
    "            RESONANCE PROTOCOL · EXECUTION CERTIFICATE",
    "═══════════════════════════════════════════════════════════",
    "",
    "┌─────────────────────────────────────────────────────────┐",
    ...PATENT_NOTICE_FULL.match(/.{1,53}/g)!.map(l => `│ ${l.padEnd(54)}│`),
    "└─────────────────────────────────────────────────────────┘",
    "",
    "1. OWNERSHIP CERTIFICATE",
    "───────────────────────────────────────────────────────────",
    `   Session ID     : ${session.id}`,
    `   Date           : ${sessionDate}`,
    `   Analysis Model : ${session.provider.toUpperCase()}`,
    `   Input Reference: ${inputRef}`,
    `   Protocol Status: ${session.status.toUpperCase()}`,
    `   Generated At   : ${generatedAt}`,
    "",
    "   This record certifies that the content identified above was",
    "   processed through the RESONANCE enforcement protocol and",
    "   that the certified output was produced under the conditions",
    "   documented in this record.",
    "",
    "2. CERTIFIED OUTPUT RECORD",
    "───────────────────────────────────────────────────────────",
    certifiedOutput,
    "",
    "3. SYMBOLIC TRANSFORMATION RECORD",
    "───────────────────────────────────────────────────────────",
    "   The following symbolic elements were identified and processed",
    "   during the analysis:",
    "",
    symbolSummary,
    "",
    "4. COPYRIGHT CLAIM STATEMENT",
    "───────────────────────────────────────────────────────────",
    `   The creator of the work identified in Session ${session.id},`,
    `   processed on ${sessionDate}, asserts original authorship of`,
    "   the symbolic content, compositional arrangements, and creative",
    "   expression documented in this record.",
    "",
    "   Original creation date: " + sessionDate,
    "   Medium: Digital/conceptual/symbolic composition",
    "   Registration reference: RESONANCE-" + session.id.toString().padStart(6, "0"),
    "",
    "5. DMCA DEFENSE TEMPLATE",
    "───────────────────────────────────────────────────────────",
    "   [USE THIS TEMPLATE IF YOUR WORK IS FALSELY CLAIMED]",
    "",
    "   To: [Platform DMCA Agent]",
    "   Re: Counter-notification for content removed from [URL]",
    "",
    `   I am the creator of the content identified in this record`,
    `   (RESONANCE Session ${session.id}, processed ${sessionDate}).`,
    "   I have a good faith belief that the content was removed as a",
    "   result of mistake or misidentification.",
    "",
    "   My work is original and was created independently. Proof of",
    "   creation and symbolic originality is documented in the",
    `   RESONANCE certified execution record attached (Session ${session.id}).`,
    "",
    "   I consent to jurisdiction of the federal district court for",
    "   the judicial district in which my address is located, and I",
    "   will accept service of process from the complainant.",
    "",
    "   Signature: _______________________",
    "   Date: " + sessionDate,
    "",
    ...(wasAutoCorrected ? [
      "",
      "6. AUTO-CORRECTION NOTICE",
      "───────────────────────────────────────────────────────────",
      "   This session's input was automatically interpreted and",
      "   structured by the RESONANCE self-correction engine.",
      `   Recovery reason: ${scDetails?.recovery_reason || "Automatic structure synthesis"}`,
      `   Recoverability score: ${scDetails?.recoverability_score ?? "N/A"}`,
      "   Original input was preserved and is available in the",
      "   audit trail for verification.",
    ] : []),
    "",
    "═══════════════════════════════════════════════════════════",
    `   RESONANCE ${certLabel} · DO NOT ALTER THIS DOCUMENT`,
    "═══════════════════════════════════════════════════════════",
  ].join("\n");

  return { document, sessionId, generatedAt };
}
