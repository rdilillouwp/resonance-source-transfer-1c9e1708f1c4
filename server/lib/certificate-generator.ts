import { createHash } from "crypto";
import { storage } from "../storage";
import { PATENT_NOTICE_FULL } from "@shared/constants";
import { selectLatestEligiblePhaseCandidate } from "./runtime/phase-artifact-validity";

export interface CertificateData {
  sessionId: number;
  document: string;
  generatedAt: string;
}

type TerminalStatus = "completed" | "hardlocked" | "hardlocked_reviewable" | "failed" | "knowledge_gap";

function getStatusConfig(status: string, wasAutoCorrected: boolean, integrityScore?: number): { label: string; subtitle: string; accentColor: string; badgeBg: string } {
  const s = status as TerminalStatus;
  const score = integrityScore ?? 100;
  if (s === "completed" && score >= 75) {
    return {
      label: wasAutoCorrected ? "Validated — AUTO-CORRECTED" : "Validated IP Record",
      subtitle: "Execution completed successfully",
      accentColor: "#00e5ff",
      badgeBg: "rgba(0,229,255,0.12)",
    };
  }
  if (s === "completed" && score >= 50) {
    return {
      label: "PROVISIONAL IP RECORD",
      subtitle: "Execution completed with reduced confidence",
      accentColor: "#facc15",
      badgeBg: "rgba(250,204,21,0.12)",
    };
  }
  if (s === "completed") {
    return {
      label: "EXECUTION RECORD - NEEDS REVIEW",
      subtitle: "Execution completed but integrity below acceptable threshold",
      accentColor: "#ef5350",
      badgeBg: "rgba(239,83,80,0.12)",
    };
  }
  if (s === "hardlocked" || s === "hardlocked_reviewable") {
    return {
      label: "EXECUTION RECORD - HARDLOCKED",
      subtitle: "Session paused: quality gate triggered review",
      accentColor: "#ffc107",
      badgeBg: "rgba(255,193,7,0.12)",
    };
  }
  if (s === "knowledge_gap") {
    return {
      label: "EXECUTION RECORD - KNOWLEDGE GAP",
      subtitle: "Session ended: insufficient data coverage",
      accentColor: "#ff9800",
      badgeBg: "rgba(255,152,0,0.12)",
    };
  }
  return {
    label: "EXECUTION RECORD - FAILED",
    subtitle: "Session encountered an error during processing",
    accentColor: "#ef5350",
    badgeBg: "rgba(239,83,80,0.12)",
  };
}

const TERMINAL_STATUSES = new Set(["completed", "hardlocked", "hardlocked_reviewable", "failed", "knowledge_gap"]);

export async function generateCertificate(sessionId: number, statusOverride?: string): Promise<CertificateData> {
  const session = await storage.getSession(sessionId);
  if (!session) throw new Error("Session not found");

  const status = statusOverride || session.status;
  if (!TERMINAL_STATUSES.has(status)) {
    throw new Error(`Cannot generate certificate for non-terminal status: ${status}`);
  }
  const logs = await storage.getAuditLogs(sessionId);

  interface PhaseAuditDetails { phaseId?: string; [key: string]: unknown; }
  const phase24Log = logs.find(l => l.action === "phase_passed" && (l.details as PhaseAuditDetails | undefined)?.phaseId === "phase_24");
  const phase21LegacyLog = !phase24Log ? logs.find(l => l.action === "phase_passed" && (l.details as PhaseAuditDetails | undefined)?.phaseId === "phase_21") : null;
  const finalPhaseLog = phase24Log || phase21LegacyLog;

  const isSuccess = status === "completed";
  const certifiedOutput = finalPhaseLog?.output?.slice(0, 3000)
    ?? (isSuccess ? "[Validated output not yet available - session may still be processing]" : "[Partial output - session did not complete successfully]");

  const latestEligiblePhase = selectLatestEligiblePhaseCandidate(logs);
  const partialOutput = !isSuccess && !finalPhaseLog && latestEligiblePhase
    ? latestEligiblePhase.output.slice(0, 2000)
    : null;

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

  const phaseRoute = session.phaseRoute || [];
  const totalPhases = phaseRoute.length || 1;
  const completedPhases = logs.filter(l => l.action === "phase_passed").length;
  const totalRetries = logs.filter(l => l.action === "phase_retried").length;
  const completionRatio = Math.min(completedPhases / totalPhases, 1);
  const baseScore = Math.round(completionRatio * 100);
  const retryPenalty = totalRetries <= 0 ? 0 : totalRetries === 1 ? 6 : totalRetries === 2 ? 12 : totalRetries <= 4 ? 20 : Math.min(30, totalRetries * 4);
  const integrityScore = status === "hardlocked" ? 0 : Math.max(0, baseScore - retryPenalty);

  const generatedAt = new Date().toISOString();
  const sessionDate = session.createdAt.toISOString().split("T")[0];

  const config = getStatusConfig(status, wasAutoCorrected, integrityScore);

  const symbolRows = extractions.length > 0
    ? extractions.map(e => `
        <tr>
          <td style="padding:6px 12px;font-weight:600;color:${config.accentColor};text-transform:uppercase;font-size:12px;letter-spacing:0.5px;white-space:nowrap;vertical-align:top;">${escHtml(e.lens)}</td>
          <td style="padding:6px 12px;color:#b0b8c8;font-size:13px;">${escHtml(e.symbols.slice(0, 6).join(", "))}</td>
        </tr>`).join("")
    : `<tr><td colspan="2" style="padding:6px 12px;color:#666;font-size:13px;font-style:italic;">No symbol data available.</td></tr>`;

  const autoCorrectionSection = wasAutoCorrected ? `
    <div style="margin-top:28px;">
      <h2 style="font-size:14px;color:${config.accentColor};letter-spacing:2px;text-transform:uppercase;margin:0 0 14px 0;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.08);">6. AUTO-CORRECTION NOTICE</h2>
      <p style="font-size:13px;color:#b0b8c8;line-height:1.7;margin:0 0 6px 0;">This session's input was automatically interpreted and structured by the RESONANCE self-correction engine.</p>
      <table style="width:100%;border-collapse:collapse;margin-top:8px;">
        <tr><td style="padding:4px 0;color:#888;font-size:12px;width:160px;">Recovery reason</td><td style="padding:4px 0;color:#b0b8c8;font-size:13px;">${escHtml(scDetails?.recovery_reason || "Automatic structure synthesis")}</td></tr>
        <tr><td style="padding:4px 0;color:#888;font-size:12px;">Recoverability score</td><td style="padding:4px 0;color:#b0b8c8;font-size:13px;">${scDetails?.recoverability_score ?? "N/A"}</td></tr>
      </table>
      <p style="font-size:12px;color:#666;margin-top:8px;">Original input was preserved and is available in the audit trail for verification.</p>
    </div>` : "";

  const partialOutputSection = partialOutput ? `
    <div style="margin-top:28px;">
      <h2 style="font-size:14px;color:${config.accentColor};letter-spacing:2px;text-transform:uppercase;margin:0 0 14px 0;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.08);">PARTIAL OUTPUT</h2>
      <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:6px;padding:16px;margin-top:8px;">
        <pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-size:12px;line-height:1.6;color:#8a93a8;font-family:'SF Mono','Fira Code','Cascadia Code',monospace;">${escHtml(partialOutput)}</pre>
      </div>
    </div>` : "";

  const copyrightSection = isSuccess ? `
    <div style="margin-top:28px;">
      <h2 style="font-size:14px;color:${config.accentColor};letter-spacing:2px;text-transform:uppercase;margin:0 0 14px 0;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.08);">4. COPYRIGHT CLAIM STATEMENT</h2>
      <p style="font-size:13px;color:#b0b8c8;line-height:1.7;margin:0 0 6px 0;">The creator of the work identified in Session ${session.id}, processed on ${sessionDate}, asserts original authorship of the symbolic content, compositional arrangements, and creative expression documented in this record.</p>
      <table style="width:100%;border-collapse:collapse;margin-top:8px;">
        <tr><td style="padding:4px 0;color:#888;font-size:12px;width:160px;">Original creation date</td><td style="padding:4px 0;color:#b0b8c8;font-size:13px;">${sessionDate}</td></tr>
        <tr><td style="padding:4px 0;color:#888;font-size:12px;">Medium</td><td style="padding:4px 0;color:#b0b8c8;font-size:13px;">Digital/conceptual/symbolic composition</td></tr>
        <tr><td style="padding:4px 0;color:#888;font-size:12px;">Registration reference</td><td style="padding:4px 0;color:#b0b8c8;font-size:13px;">RESONANCE-${session.id.toString().padStart(6, "0")}</td></tr>
      </table>
    </div>
    <div style="margin-top:28px;">
      <h2 style="font-size:14px;color:${config.accentColor};letter-spacing:2px;text-transform:uppercase;margin:0 0 14px 0;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.08);">5. DMCA DEFENSE TEMPLATE</h2>
      <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:6px;padding:16px;">
        <p style="font-size:11px;color:${config.accentColor};text-transform:uppercase;letter-spacing:1px;margin:0 0 12px 0;">Use this template if your work is falsely claimed</p>
        <p style="font-size:13px;color:#b0b8c8;line-height:1.7;margin:0 0 8px 0;">To: [Platform DMCA Agent]<br/>Re: Counter-notification for content removed from [URL]</p>
        <p style="font-size:13px;color:#b0b8c8;line-height:1.7;margin:0 0 8px 0;">I am the creator of the content identified in this record (RESONANCE Session ${session.id}, processed ${sessionDate}). I have a good faith belief that the content was removed as a result of mistake or misidentification.</p>
        <p style="font-size:13px;color:#b0b8c8;line-height:1.7;margin:0 0 8px 0;">My work is original and was created independently. Proof of creation and symbolic originality is documented in the RESONANCE validated execution record attached (Session ${session.id}).</p>
        <p style="font-size:13px;color:#b0b8c8;line-height:1.7;margin:0 0 8px 0;">I consent to jurisdiction of the federal district court for the judicial district in which my address is located, and I will accept service of process from the complainant.</p>
        <p style="font-size:13px;color:#888;margin:12px 0 0 0;">Signature: _______________________<br/>Date: ${sessionDate}</p>
      </div>
    </div>` : "";

  const document = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>RESONANCE ${config.label} - Session ${session.id}</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap');
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { background: #080a10; color: #c8cdd8; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; }
  .container { max-width: 700px; margin: 0 auto; padding: 40px 24px; }
  .mono { font-family: 'JetBrains Mono', 'SF Mono', 'Fira Code', monospace; }
</style>
</head>
<body>
<div class="container">

  <!-- Header -->
  <div style="text-align:center;padding:32px 0 24px 0;border-bottom:1px solid rgba(255,255,255,0.06);">
    <div style="font-size:11px;letter-spacing:4px;color:#555;text-transform:uppercase;margin-bottom:8px;" class="mono">RESONANCE PROTOCOL</div>
    <h1 style="font-size:22px;font-weight:600;color:#e8ecf2;letter-spacing:1px;margin:0 0 12px 0;">${escHtml(config.label)}</h1>
    <div style="display:inline-block;background:${config.badgeBg};border:1px solid ${config.accentColor}33;border-radius:4px;padding:4px 14px;">
      <span style="font-size:11px;color:${config.accentColor};letter-spacing:1.5px;font-weight:500;" class="mono">${escHtml(config.subtitle.toUpperCase())}</span>
    </div>
  </div>

  <!-- Patent Notice -->
  <div style="margin-top:24px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);border-radius:6px;padding:14px 16px;">
    <p style="font-size:10px;color:#555;line-height:1.6;letter-spacing:0.2px;">${escHtml(PATENT_NOTICE_FULL)}</p>
  </div>

  <!-- Section 1: Session Metadata -->
  <div style="margin-top:28px;">
    <h2 style="font-size:14px;color:${config.accentColor};letter-spacing:2px;text-transform:uppercase;margin:0 0 14px 0;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.08);">1. ${isSuccess ? "OWNERSHIP CERTIFICATE" : "SESSION RECORD"}</h2>
    <table style="width:100%;border-collapse:collapse;">
      <tr><td style="padding:6px 0;color:#888;font-size:12px;width:160px;" class="mono">Session ID</td><td style="padding:6px 0;color:#e8ecf2;font-size:14px;font-weight:500;" class="mono">${session.id}</td></tr>
      <tr><td style="padding:6px 0;color:#888;font-size:12px;" class="mono">Date</td><td style="padding:6px 0;color:#b0b8c8;font-size:13px;">${sessionDate}</td></tr>
      <tr><td style="padding:6px 0;color:#888;font-size:12px;" class="mono">Analysis Model</td><td style="padding:6px 0;color:#b0b8c8;font-size:13px;">${escHtml(session.provider.toUpperCase())}</td></tr>
      <tr><td style="padding:6px 0;color:#888;font-size:12px;" class="mono">Input Reference</td><td style="padding:6px 0;color:#b0b8c8;font-size:13px;" class="mono">${inputRef}</td></tr>
      <tr><td style="padding:6px 0;color:#888;font-size:12px;" class="mono">Protocol Status</td><td style="padding:6px 0;font-size:13px;font-weight:600;color:${config.accentColor};">${escHtml(status.toUpperCase())}</td></tr>
      <tr><td style="padding:6px 0;color:#888;font-size:12px;" class="mono">Generated At</td><td style="padding:6px 0;color:#b0b8c8;font-size:13px;">${generatedAt}</td></tr>
    </table>
    ${isSuccess ? `<p style="font-size:13px;color:#8a93a8;line-height:1.7;margin-top:14px;">This record confirms that the content identified above was processed through the RESONANCE enforcement protocol and that the validated output was produced under the conditions documented in this record.</p>` : `<p style="font-size:13px;color:#8a93a8;line-height:1.7;margin-top:14px;">This record documents that the content identified above was submitted to the RESONANCE protocol. The session did not complete successfully. See status above for details.</p>`}
  </div>

  <!-- Section 2: Output Record -->
  <div style="margin-top:28px;">
    <h2 style="font-size:14px;color:${config.accentColor};letter-spacing:2px;text-transform:uppercase;margin:0 0 14px 0;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.08);">2. ${isSuccess ? "VALIDATED OUTPUT RECORD" : "OUTPUT RECORD"}</h2>
    <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:6px;padding:16px;margin-top:8px;">
      <pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-size:12px;line-height:1.6;color:#8a93a8;font-family:'JetBrains Mono','SF Mono','Fira Code',monospace;">${escHtml(certifiedOutput)}</pre>
    </div>
  </div>

  ${partialOutputSection}

  <!-- Section 3: Symbolic Transformation Record -->
  <div style="margin-top:28px;">
    <h2 style="font-size:14px;color:${config.accentColor};letter-spacing:2px;text-transform:uppercase;margin:0 0 14px 0;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.08);">3. SYMBOLIC TRANSFORMATION RECORD</h2>
    <p style="font-size:13px;color:#8a93a8;margin:0 0 12px 0;">The following symbolic elements were identified and processed during the analysis:</p>
    <table style="width:100%;border-collapse:collapse;background:rgba(255,255,255,0.02);border-radius:6px;">
      ${symbolRows}
    </table>
  </div>

  ${copyrightSection}

  ${autoCorrectionSection}

  <!-- Footer -->
  <div style="margin-top:40px;padding-top:20px;border-top:2px solid rgba(255,255,255,0.06);text-align:center;">
    <div style="font-size:11px;letter-spacing:3px;color:#444;text-transform:uppercase;margin-bottom:6px;" class="mono">RESONANCE ${escHtml(config.label)}</div>
    <div style="font-size:10px;color:#333;letter-spacing:0.5px;">DO NOT ALTER THIS DOCUMENT</div>
  </div>

</div>
</body>
</html>`;

  return { document, sessionId, generatedAt };
}

function escHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
