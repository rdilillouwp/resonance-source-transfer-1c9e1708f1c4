import { createHash } from "node:crypto";
import { storage } from "../../storage";
import { featureFlags } from "./feature-flags";
import type { ObjectiveScoresData } from "@shared/schema";
import { getCanonicalFinalAnswer } from "@shared/v2-output-authority";
import {
  buildCanonicalProofChain,
  buildLegacyProofChain,
  genesisHash,
  CURRENT_PROOF_VERSION,
  PROOF_VERSION_LEGACY,
} from "./proof/step-hash";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

export interface ProofCertificateData {
  sessionId: number;
  runId: string;
  createdAt: string;
  provider: string;
  routeProfile: string;
  protocolVersion: string;
  executionVersion: string;
  executionMode: string;
  integrityScore: number;
  certificationStatus: string;
  validationResult: string;
  qualityGatePassed: boolean;
  rootHash: string | null;
  proofVersion: number | null;
  /**
   * Task #2215 (Slice 3/4): content hash of the merged capability document, when
   * one was persisted (composite, flag-ON sessions). Surfaced as SEPARATE
   * certificate metadata — it intentionally does NOT participate in the proof
   * chain / rootHash, so the certificate root stays consistent with the
   * separately-persisted proofRootHash and the (unowned) public verification
   * surface, both of which rebuild the chain from phase executions only. null
   * when the flag is OFF or no document was persisted.
   */
  mergedCapabilityDocumentHash: string | null;
  phasesVerified: number;
  totalPhases: number;
  genesisHash: string | null;
  verificationUrl: string;
  phases: Array<{
    phaseId: string;
    phaseNumber: number | string;
    status: "pass" | "partial" | "fail" | "skip";
    retries: number;
  }>;
  /**
   * Owner-only "report card" detail: the original prompt, the delivered
   * answer, a scoring breakdown, and a comparison against the raw baseline
   * call (when one was recorded). Populated ONLY when generateProofCertificate
   * is called with includeReportCard=true — the owner/admin-gated certificate
   * endpoint opts in explicitly. The public /verify endpoint (server/routers/verify.ts)
   * never calls generateProofCertificate and therefore never sees this field.
   * Text fields are truncated (with a note) to keep the certificate a
   * reasonable size; truncation never removes the fact that it occurred.
   */
  reportCard: {
    prompt: string | null;
    promptTruncated: boolean;
    answer: string | null;
    answerTruncated: boolean;
    objectiveScores: ObjectiveScoresData | null;
    comparison: {
      baselineAvailable: boolean;
      baselineSourceType: string | null;
      standardOutput: string | null;
      standardOutputTruncated: boolean;
    };
  } | null;
}

function computeCanonicalIntegrityScore(
  status: "completed" | "hardlocked",
  totalRetries: number,
  completedCount: number,
  routePhaseCount: number,
  externalConstraintRetries: number = 0,
  infrastructureRetries: number = 0
): number {
  const totalPhases = routePhaseCount > 0 ? routePhaseCount : 1;
  if (status === "hardlocked") return 0;
  const completionRatio = totalPhases > 0 ? completedCount / totalPhases : 0;
  const baseScore = Math.round(completionRatio * 100);
  const penalizedRetries = Math.max(0, totalRetries - externalConstraintRetries - infrastructureRetries);
  let retryPenalty = 0;
  if (penalizedRetries <= 0) retryPenalty = 0;
  else if (penalizedRetries === 1) retryPenalty = 6;
  else if (penalizedRetries === 2) retryPenalty = 12;
  else if (penalizedRetries <= 4) retryPenalty = 20;
  else retryPenalty = Math.min(30, penalizedRetries * 4);
  return Math.max(0, baseScore - retryPenalty);
}

const REPORT_CARD_TEXT_LIMIT = 20_000;

function truncateReportCardText(text: string): { value: string; truncated: boolean } {
  if (text.length <= REPORT_CARD_TEXT_LIMIT) return { value: text, truncated: false };
  return { value: text.slice(0, REPORT_CARD_TEXT_LIMIT), truncated: true };
}

export async function generateProofCertificate(
  sessionId: number,
  baseUrl: string,
  includeReportCard: boolean = false,
): Promise<{ html: string; data: ProofCertificateData }> {
  const session = await storage.getSession(sessionId);
  if (!session) throw new Error("Session not found");

  if (session.status !== "completed") {
    throw new Error("Certificate is only available for completed sessions");
  }

  const phaseExecutions = await storage.getPhaseExecutions(sessionId);
  const logs = await storage.getAuditLogs(sessionId);

  const passedPhases = phaseExecutions.filter(pe => pe.status === "passed" || pe.status === "degraded");
  const totalRetries = phaseExecutions.reduce((sum, pe) => sum + pe.retries, 0);
  const totalExternalConstraintRetries = phaseExecutions.reduce((sum, pe) => sum + (pe.externalConstraintRetries ?? 0), 0);
  const totalInfrastructureRetries = phaseExecutions.reduce((sum, pe) => sum + (pe.infrastructureRetries ?? 0), 0);

  const sessionPhaseRoute = session.phaseRoute || [];
  const routePhaseCount = sessionPhaseRoute.length;
  const completedCount = passedPhases.length;

  const integrityScore = computeCanonicalIntegrityScore(
    "completed",
    totalRetries,
    completedCount,
    routePhaseCount,
    totalExternalConstraintRetries,
    totalInfrastructureRetries
  );

  const qualityGatePassed = integrityScore >= 70;

  const scLog = logs.find(l => l.action === "self_correction");
  const wasAutoCorrected = !!scLog?.details?.auto_corrected;

  let validationResult: string;
  // Task #1049: under TERMINAL_OUTCOME_V2 the certificate's validationResult
  // must agree with the V2 publication-state truth — not be re-derived from
  // local quality-gate signals that can disagree (e.g. integrityScore is
  // high but the V2 chokepoint stamped advisory/withheld).
  const { isTerminalOutcomeV2Enabled } = await import("./terminal-outcome/feature-flag");
  const v2On = isTerminalOutcomeV2Enabled();
  if (v2On) {
    const ps = (session.publicationState as string | null) ?? null;
    if (ps === "certified") {
      validationResult = wasAutoCorrected ? "Validated Analysis - AUTO-CORRECTED" : "Validated Analysis";
    } else if (ps === "advisory") {
      validationResult = "ADVISORY";
    } else if (ps === "withheld") {
      validationResult = "WITHHELD";
    } else {
      validationResult = "NEEDS REVIEW";
    }
  } else if (qualityGatePassed) {
    validationResult = wasAutoCorrected ? "Validated Analysis - AUTO-CORRECTED" : "Validated Analysis";
  } else {
    validationResult = "NEEDS REVIEW";
  }

  const orderedExecutions = [...phaseExecutions].sort((a, b) => {
    const aIdx = sessionPhaseRoute.indexOf(a.phaseId);
    const bIdx = sessionPhaseRoute.indexOf(b.phaseId);
    if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
    return new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
  });

  const steps = orderedExecutions.map(pe => ({
    phaseId: pe.phaseId,
    outputHash: pe.stepHash || createHash("sha256").update(`${pe.phaseId}:${pe.status}`).digest("hex"),
    timestamp: pe.stepHashTimestamp ? parseInt(pe.stepHashTimestamp as string, 10) : new Date(pe.updatedAt).getTime(),
    phaseInputHash: pe.phaseInputHash ?? undefined,
    phaseOutputHash: pe.phaseOutputHash ?? undefined,
    proofVersion: pe.proofVersion ?? undefined,
  }));

  const proofChainResult = (() => {
    if (steps.length === 0) return null;
    const hasCanonical = steps.every(s => s.proofVersion === CURRENT_PROOF_VERSION && s.phaseInputHash && s.phaseOutputHash);
    if (hasCanonical) {
      const canonicalSteps = steps.map(s => ({
        phaseId: s.phaseId,
        phaseInputHash: s.phaseInputHash!,
        phaseOutputHash: s.phaseOutputHash!,
        timestamp: s.timestamp,
      }));
      const result = buildCanonicalProofChain(canonicalSteps);
      return { ...result, proofVersion: CURRENT_PROOF_VERSION };
    }
    const legacySteps = steps.map(s => ({
      phaseId: s.phaseId,
      outputHash: s.outputHash,
      timestamp: s.timestamp,
    }));
    const result = buildLegacyProofChain(legacySteps);
    return { ...result, proofVersion: PROOF_VERSION_LEGACY };
  })();
  const genesis = genesisHash(sessionId);

  const phaseExecMap = new Map(phaseExecutions.map(pe => [pe.phaseId, pe]));

  const phases = sessionPhaseRoute.map((phaseId, idx) => {
    const exec = phaseExecMap.get(phaseId);
    const phaseNum = (() => {
      const m = phaseId.match(/\d+/);
      return m ? parseInt(m[0]) : idx + 1;
    })();
    if (!exec) {
      return { phaseId, phaseNumber: phaseNum, status: "skip" as const, retries: 0 };
    }
    return {
      phaseId,
      phaseNumber: phaseNum,
      status: exec.status === "passed" ? "pass" as const : exec.status === "degraded" ? "partial" as const : "fail" as const,
      retries: exec.retries,
    };
  });

  const runId = `RUN-${sessionId.toString().padStart(5, "0")}`;
  const routeProfile = (session.routeProfile as string) || "full";
  // Task #2229 (WS2): derive executionMode from persisted coverage rather than
  // hardcoding "COMPLETE". A session with any recorded skip records or an
  // enforcement_coverage_ratio below 1.0 ran fewer phases than the full route
  // plan — label that honestly as "PARTIAL".
  const executionMode = (() => {
    const sessionAi = (session.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
    const coverageData = sessionAi.executionCoverage as { enforcement_coverage_ratio?: number } | undefined;
    const skipRecords = (sessionAi.skipRecords as unknown[] | undefined) ?? [];
    if (
      skipRecords.length > 0 ||
      (coverageData?.enforcement_coverage_ratio !== undefined &&
        coverageData.enforcement_coverage_ratio < 1.0)
    ) {
      return "PARTIAL";
    }
    return "COMPLETE";
  })();
  const verificationHash = createHash("sha256")
    .update(`verify:${sessionId}:${session.createdAt.toISOString()}`)
    .digest("hex")
    .substring(0, 32);
  const verificationUrl = `${baseUrl}/verify/${verificationHash}`;

  // Owner-only report card (Task: certificate expansion). Only computed when
  // the caller explicitly opts in — the owner/admin-gated download endpoint
  // does; the public /verify surface never calls this function at all.
  const reportCard = includeReportCard
    ? (() => {
        const promptRaw = logs.find(l => l.action === "session_input")?.prompt || null;
        const promptResult = promptRaw ? truncateReportCardText(promptRaw) : null;

        const aiData = (session.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
        const answerRaw = getCanonicalFinalAnswer(aiData as unknown as Record<string, unknown>) || session.synthesizedOutput || null;
        const answerResult = answerRaw ? truncateReportCardText(answerRaw) : null;

        const objectiveScores = (session.objectiveScores as ObjectiveScoresData | null) ?? null;

        const standardOutputRaw = session.standardOutput || null;
        const standardOutputResult = standardOutputRaw ? truncateReportCardText(standardOutputRaw) : null;

        return {
          prompt: promptResult?.value ?? null,
          promptTruncated: promptResult?.truncated ?? false,
          answer: answerResult?.value ?? null,
          answerTruncated: answerResult?.truncated ?? false,
          objectiveScores,
          comparison: {
            baselineAvailable: !!standardOutputRaw,
            baselineSourceType: session.baselineSourceType || null,
            standardOutput: standardOutputResult?.value ?? null,
            standardOutputTruncated: standardOutputResult?.truncated ?? false,
          },
        };
      })()
    : null;

  const certData: ProofCertificateData = {
    sessionId,
    runId,
    createdAt: session.createdAt.toISOString(),
    provider: session.provider.toUpperCase(),
    routeProfile,
    protocolVersion: session.protocolVersion || "1.1",
    executionVersion: session.executionVersion || "legacy",
    executionMode,
    integrityScore,
    // BUG-001: certificationStatus must agree with the persisted publication state.
    // When V2 is active, the canonical publication state is the source of truth.
    // A session that is withheld or failed MUST NOT appear as "certified" in the
    // proof certificate, regardless of what the local quality-gate score says.
    //
    // Task #2216 (Slice 4/4) — composite cross-capability-tension cert rule
    // (certify + disclose) is realized HERE via this same publicationState
    // projection — there is NO cert-local divergent downgrade (architect Q1):
    //   • A DISCLOSED cross-capability disagreement does not set a restrictive
    //     publicationState, so it falls through to the quality-gate score and
    //     remains certifiable.
    //   • A SILENTLY-OMITTED high-severity tension (the integrity inverse) is
    //     caught upstream in the finalization gate, which sets publicationState
    //     to the EXISTING restrictive value ("withheld"); that maps to
    //     "needs_review" below — no new code path, no new reason code.
    certificationStatus: (() => {
      if (v2On) {
        const ps = (session.publicationState as string | null) ?? null;
        if (ps === "withheld" || ps === "failed") return "needs_review";
        if (ps === "advisory") return "advisory";
        // Task #2229 (WS2 — BUG-001): when publicationState is explicitly
        // "certified", the locked state IS the source of truth. Return
        // "certified" directly — do NOT re-derive from qualityGatePassed,
        // which is a local render-time signal that can disagree with the
        // persisted canonical publication decision.
        if (ps === "certified") return "certified";
        // ps is null or an unrecognised value: fall back to quality-gate score.
      }
      return qualityGatePassed ? "certified" : "needs_review";
    })(),
    validationResult,
    qualityGatePassed,
    rootHash: proofChainResult?.rootHash || null,
    proofVersion: proofChainResult?.proofVersion || null,
    // Task #2215 (Slice 3/4): separate certificate metadata (NOT a proof-chain
    // leaf). Populated only for composite, flag-ON sessions; null otherwise, so
    // flag-OFF certificates are byte-identical.
    mergedCapabilityDocumentHash: (() => {
      if (!featureFlags.additiveCapabilityCompositionV1) return null;
      const mcd = session.mergedCapabilityDocument;
      if (mcd && typeof mcd === "object") {
        const ch = (mcd as Record<string, unknown>).contentHash;
        if (typeof ch === "string" && ch.length > 0) return ch;
      }
      return null;
    })(),
    phasesVerified: completedCount,
    totalPhases: routePhaseCount,
    genesisHash: genesis,
    verificationUrl,
    phases,
    reportCard,
  };

  const sourceDoc = await storage.getSourceDocumentBySession(sessionId);
  const html = renderProofCertificateHtml(certData, sourceDoc ?? null);
  return { html, data: certData };
}

function escHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * BUG-002: Sanitize a verification URL so it can be safely embedded in an
 * HTML href attribute. Allows only https: URLs — any other scheme (javascript:,
 * data:, http:, etc.) is replaced with a safe placeholder so the certificate
 * cannot be used as an XSS vector even when data.verificationUrl is attacker-
 * controlled. escHtml() alone cannot prevent javascript: injection because it
 * only escapes HTML entities, not URI schemes.
 */
function sanitizeVerificationUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") {
      // BUG-002: Block any non-https scheme (javascript:, data:, http:, blob:, etc.).
      // Log so ops can detect attempts to inject attacker-controlled URLs into certificates.
      console.warn(
        `[BUG-002][CERT-URL-BLOCKED] sanitizeVerificationUrl: rejected non-https scheme ` +
        `"${parsed.protocol}" — returning safe placeholder.`,
      );
      return "#invalid-url";
    }
    return escHtml(url);
  } catch {
    // Malformed URL — cannot determine scheme; fail closed.
    return "#invalid-url";
  }
}

function renderProofCertificateHtml(data: ProofCertificateData, sourceDoc?: { filename: string; charCount: number } | null): string {
  const dateStr = new Date(data.createdAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });

  const isCertified = data.qualityGatePassed && data.certificationStatus === "certified";
  const statusColor = isCertified ? "#00e5ff" : "#ffbf00";
  const statusLabel = isCertified ? "CERTIFIED" : "NEEDS REVIEW";
  const statusIcon = isCertified ? "&#x2713;" : "&#x26A0;";

  const phaseRows = data.phases
    .map((p) => {
      const statusStyle =
        p.status === "pass"
          ? 'color:#00e5ff;'
          : p.status === "fail"
          ? 'color:#ef4444;'
          : 'color:#666;';
      const statusText =
        p.status === "pass" ? "PASS" : p.status === "fail" ? "FAIL" : "SKIP";
      return `<tr>
        <td style="padding:6px 12px;border-bottom:1px solid #1a1f2e;font-family:monospace;font-size:12px;color:#8a9bb5;">P${escHtml(String(p.phaseNumber))}</td>
        <td style="padding:6px 12px;border-bottom:1px solid #1a1f2e;font-family:monospace;font-size:12px;color:#8a9bb5;">${escHtml(p.phaseId)}</td>
        <td style="padding:6px 12px;border-bottom:1px solid #1a1f2e;font-family:monospace;font-size:12px;font-weight:bold;${statusStyle}">${statusText}</td>
        <td style="padding:6px 12px;border-bottom:1px solid #1a1f2e;font-family:monospace;font-size:12px;color:#8a9bb5;">${p.retries > 0 ? p.retries : "—"}</td>
      </tr>`;
    })
    .join("\n");

  const rootHashFull = data.rootHash || "N/A";
  const genesisHashFull = data.genesisHash || "N/A";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Proof Certificate — ${escHtml(data.runId)}</title>
<style>
  @media print {
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .no-print { display: none !important; }
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    background: #060d14;
    color: #c8d6e5;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    line-height: 1.6;
    padding: 40px 20px;
  }
  .container {
    max-width: 800px;
    margin: 0 auto;
    background: #0a1018;
    border: 1px solid rgba(0,229,255,0.15);
    border-radius: 12px;
    overflow: hidden;
  }
  .header {
    background: linear-gradient(135deg, rgba(0,229,255,0.08) 0%, rgba(0,229,255,0.02) 100%);
    border-bottom: 1px solid rgba(0,229,255,0.12);
    padding: 32px 40px;
    text-align: center;
  }
  .header-brand {
    font-size: 11px;
    letter-spacing: 0.3em;
    color: rgba(0,229,255,0.5);
    text-transform: uppercase;
    margin-bottom: 8px;
  }
  .header-title {
    font-size: 24px;
    font-weight: 700;
    letter-spacing: 0.15em;
    color: #e5e9f0;
    text-transform: uppercase;
    margin-bottom: 12px;
  }
  .status-badge {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px 20px;
    border-radius: 24px;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: 0.15em;
    text-transform: uppercase;
    background: ${isCertified ? 'rgba(0,229,255,0.1)' : 'rgba(255,191,0,0.1)'};
    border: 1px solid ${isCertified ? 'rgba(0,229,255,0.3)' : 'rgba(255,191,0,0.3)'};
    color: ${statusColor};
  }
  .section {
    padding: 24px 40px;
    border-bottom: 1px solid rgba(0,229,255,0.06);
  }
  .section:last-child { border-bottom: none; }
  .section-title {
    font-size: 11px;
    letter-spacing: 0.25em;
    color: rgba(0,229,255,0.5);
    text-transform: uppercase;
    font-weight: 700;
    margin-bottom: 16px;
    padding-bottom: 8px;
    border-bottom: 1px solid rgba(0,229,255,0.08);
  }
  .meta-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px 32px;
  }
  .meta-label {
    font-size: 10px;
    letter-spacing: 0.15em;
    color: rgba(0,229,255,0.35);
    text-transform: uppercase;
    margin-bottom: 2px;
  }
  .meta-value {
    font-size: 14px;
    font-family: monospace;
    color: #c8d6e5;
    font-weight: 600;
  }
  .score-display {
    text-align: center;
    padding: 20px;
    background: rgba(0,229,255,0.03);
    border: 1px solid rgba(0,229,255,0.08);
    border-radius: 8px;
    margin-bottom: 16px;
  }
  .score-number {
    font-size: 48px;
    font-weight: 700;
    color: ${statusColor};
    font-family: monospace;
    line-height: 1;
  }
  .score-label {
    font-size: 11px;
    letter-spacing: 0.2em;
    color: rgba(0,229,255,0.4);
    text-transform: uppercase;
    margin-top: 4px;
  }
  .proof-hash {
    font-family: monospace;
    font-size: 12px;
    color: rgba(0,229,255,0.7);
    background: rgba(0,229,255,0.04);
    border: 1px solid rgba(0,229,255,0.1);
    border-radius: 6px;
    padding: 8px 12px;
    word-break: break-all;
  }
  .phase-table {
    width: 100%;
    border-collapse: collapse;
  }
  .phase-table th {
    padding: 8px 12px;
    text-align: left;
    font-size: 10px;
    letter-spacing: 0.15em;
    color: rgba(0,229,255,0.4);
    text-transform: uppercase;
    border-bottom: 1px solid rgba(0,229,255,0.1);
    font-weight: 700;
  }
  .verify-section {
    text-align: center;
    padding: 24px 40px 32px;
    background: rgba(0,229,255,0.02);
  }
  .verify-url {
    display: inline-block;
    margin-top: 8px;
    font-family: monospace;
    font-size: 13px;
    color: rgba(0,229,255,0.7);
    background: rgba(0,229,255,0.05);
    border: 1px solid rgba(0,229,255,0.15);
    border-radius: 6px;
    padding: 10px 20px;
    text-decoration: none;
    word-break: break-all;
  }
  .verify-url:hover { background: rgba(0,229,255,0.1); }
  .footer {
    text-align: center;
    padding: 20px 40px;
    border-top: 1px solid rgba(0,229,255,0.06);
  }
  .footer-text {
    font-size: 11px;
    color: rgba(255,255,255,0.25);
    line-height: 1.8;
  }
  .print-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 10px 24px;
    background: rgba(0,229,255,0.15);
    border: 1px solid rgba(0,229,255,0.3);
    color: #00e5ff;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    letter-spacing: 0.05em;
    margin-top: 16px;
  }
  .print-btn:hover { background: rgba(0,229,255,0.25); }
</style>
</head>
<body>
<div class="container">
  <div class="header">
    <div class="header-brand">Resonance Protocol</div>
    <div class="header-title">Proof Certificate</div>
    <div class="status-badge">
      <span style="font-size:18px;">${statusIcon}</span>
      ${statusLabel}
    </div>
  </div>

  <div class="section">
    <div class="section-title">Session Metadata</div>
    <div class="meta-grid">
      <div>
        <div class="meta-label">Session ID</div>
        <div class="meta-value">#${data.sessionId}</div>
      </div>
      <div>
        <div class="meta-label">Run ID</div>
        <div class="meta-value">${escHtml(data.runId)}</div>
      </div>
      <div>
        <div class="meta-label">Date</div>
        <div class="meta-value">${escHtml(dateStr)}</div>
      </div>
      <div>
        <div class="meta-label">Provider</div>
        <div class="meta-value">${escHtml(data.provider)}</div>
      </div>
      <div>
        <div class="meta-label">Execution Mode</div>
        <div class="meta-value">${escHtml(data.executionMode)}</div>
      </div>
      <div>
        <div class="meta-label">Protocol Version</div>
        <div class="meta-value">v${escHtml(data.protocolVersion)}</div>
      </div>
      <div>
        <div class="meta-label">Execution Version</div>
        <div class="meta-value">${escHtml(data.executionVersion)}</div>
      </div>
      <div>
        <div class="meta-label">Route Profile</div>
        <div class="meta-value" style="text-transform:capitalize;">${escHtml(data.routeProfile)}</div>
      </div>
      <div>
        <div class="meta-label">Validation Result</div>
        <div class="meta-value">${escHtml(data.validationResult)}</div>
      </div>
    </div>
    ${sourceDoc ? `<div style="margin-top:16px;padding-top:12px;border-top:1px solid rgba(0,229,255,0.08);">
      <div class="meta-label" style="margin-bottom:4px;">Source Document</div>
      <div style="font-family:monospace;font-size:13px;color:#c8d6e5;">${escHtml(sourceDoc.filename)} <span style="color:rgba(200,214,229,0.45);font-size:11px;">(${sourceDoc.charCount.toLocaleString()} chars)</span></div>
    </div>` : ""}
  </div>

  <div class="section">
    <div class="section-title">Integrity &amp; Certification</div>
    <div class="score-display">
      <div class="score-number">${data.integrityScore}%</div>
      <div class="score-label">Integrity Score</div>
    </div>
    <div class="meta-grid">
      <div>
        <div class="meta-label">Certification Status</div>
        <div class="meta-value" style="color:${statusColor}">${statusLabel}</div>
      </div>
      <div>
        <div class="meta-label">Quality Gate</div>
        <div class="meta-value" style="color:${data.qualityGatePassed ? '#22c55e' : '#ef4444'}">${data.qualityGatePassed ? 'PASSED' : 'FLAGGED'}</div>
      </div>
      <div>
        <div class="meta-label">Phases Verified</div>
        <div class="meta-value">${data.phasesVerified} / ${data.totalPhases}</div>
      </div>
      <div>
        <div class="meta-label">Proof Version</div>
        <div class="meta-value">${data.proofVersion ? `v${data.proofVersion}` : 'N/A'}</div>
      </div>
    </div>
  </div>

  <div class="section">
    <div class="section-title">Proof Chain Summary</div>
    <div style="margin-bottom:12px;">
      <div class="meta-label" style="margin-bottom:4px;">Root Hash</div>
      <div class="proof-hash">${escHtml(rootHashFull)}</div>
    </div>
    <div style="margin-bottom:12px;">
      <div class="meta-label" style="margin-bottom:4px;">Genesis Hash</div>
      <div class="proof-hash">${escHtml(genesisHashFull)}</div>
    </div>
    ${data.mergedCapabilityDocumentHash ? `<div style="margin-bottom:12px;">
      <div class="meta-label" style="margin-bottom:4px;">Merged Capability Document Hash</div>
      <div class="proof-hash">${escHtml(data.mergedCapabilityDocumentHash)}</div>
    </div>` : ''}
    <div class="meta-grid" style="margin-top:12px;">
      <div>
        <div class="meta-label">Phases in Chain</div>
        <div class="meta-value">${data.phasesVerified}</div>
      </div>
      <div>
        <div class="meta-label">Chain Integrity</div>
        <div class="meta-value" style="color:${data.rootHash ? '#22c55e' : '#666'}">${data.rootHash ? 'VALID' : 'NO CHAIN'}</div>
      </div>
    </div>
  </div>

  <div class="section">
    <div class="section-title">Phase Execution Summary</div>
    <table class="phase-table">
      <thead>
        <tr>
          <th>Phase</th>
          <th>ID</th>
          <th>Status</th>
          <th>Retries</th>
        </tr>
      </thead>
      <tbody>
        ${phaseRows}
      </tbody>
    </table>
  </div>

  ${renderReportCardSection(data.reportCard)}

  <div class="verify-section">
    <div class="section-title" style="border-bottom:none;padding-bottom:0;">Independent Verification</div>
    <p style="font-size:12px;color:rgba(255,255,255,0.35);margin-bottom:12px;">
      Verify this certificate independently by visiting the verification URL below.<br>
      The proof chain can be re-validated against the Resonance Protocol verification endpoint.
    </p>
    <a href="${sanitizeVerificationUrl(data.verificationUrl)}" class="verify-url" target="_blank" rel="noopener">${escHtml(data.verificationUrl)}</a>
    <div class="no-print">
      <button class="print-btn" onclick="window.print()">&#x1F5B6; Save as PDF</button>
    </div>
  </div>

  <div class="footer">
    <div class="footer-text">
      This certificate was generated by RESONANCE AI Content Analysis Engine v${escHtml(data.protocolVersion)}.<br>
      It serves as a portable proof that this analysis session was protocol-certified.<br>
      The hash chain above can be independently verified using the verification URL.<br>
      ${data.reportCard
        ? "This certificate includes the original prompt and delivered answer below — keep it as private as you would the analysis itself."
        : "This document does not contain the analysis output — it is a proof document only."}<br><br>
      Generated: ${new Date().toISOString()}
    </div>
  </div>
</div>
</body>
</html>`;
}

function renderReportCardTextBlock(label: string, text: string | null, truncated: boolean): string {
  if (!text) return "";
  return `<div style="margin-bottom:16px;">
      <div class="meta-label" style="margin-bottom:6px;">${escHtml(label)}</div>
      <div style="font-family:monospace;font-size:12px;line-height:1.7;color:#c8d6e5;background:rgba(0,229,255,0.03);border:1px solid rgba(0,229,255,0.08);border-radius:6px;padding:12px 16px;white-space:pre-wrap;word-break:break-word;">${escHtml(text)}</div>
      ${truncated ? '<div style="font-size:11px;color:rgba(255,191,0,0.7);margin-top:4px;">Truncated for length — this certificate stores only the first portion of this text.</div>' : ''}
    </div>`;
}

function renderReportCardSection(reportCard: ProofCertificateData["reportCard"]): string {
  if (!reportCard) return "";

  const scoringBlock = (() => {
    const os = reportCard.objectiveScores;
    if (!os) return "";
    const rows: string[] = [];
    if (typeof os.compositeMargin === "number") rows.push(`<div><div class="meta-label">Composite Margin</div><div class="meta-value">${escHtml(String(os.compositeMargin))}</div></div>`);
    if (typeof os.outcomeMargin === "number") rows.push(`<div><div class="meta-label">Outcome Margin</div><div class="meta-value">${escHtml(String(os.outcomeMargin))}</div></div>`);
    if (typeof os.processMargin === "number") rows.push(`<div><div class="meta-label">Process Margin</div><div class="meta-value">${escHtml(String(os.processMargin))}</div></div>`);
    if (typeof os.verdict === "string" && os.verdict) rows.push(`<div><div class="meta-label">Verdict</div><div class="meta-value">${escHtml(os.verdict)}</div></div>`);
    if (rows.length === 0) return "";
    return `<div class="meta-grid" style="margin-bottom:16px;">${rows.join("\n")}</div>`;
  })();

  const comparisonBlock = reportCard.comparison.baselineAvailable
    ? `<div style="margin-top:8px;">
        <div class="meta-label" style="margin-bottom:6px;">Baseline Type</div>
        <div class="meta-value" style="margin-bottom:12px;">${escHtml(reportCard.comparison.baselineSourceType || "unknown")}</div>
        ${renderReportCardTextBlock("Raw Baseline Output (Standard, single-call)", reportCard.comparison.standardOutput, reportCard.comparison.standardOutputTruncated)}
      </div>`
    : `<p style="font-size:12px;color:rgba(255,255,255,0.35);">No raw baseline call was recorded for this session, so no side-by-side comparison is available.</p>`;

  return `<div class="section">
    <div class="section-title">Report Card (Private — Owner Only)</div>
    ${renderReportCardTextBlock("Original Prompt", reportCard.prompt, reportCard.promptTruncated)}
    ${renderReportCardTextBlock("Delivered Answer", reportCard.answer, reportCard.answerTruncated)}
    ${scoringBlock}
    <div class="meta-label" style="margin-bottom:6px;">Comparison vs. Standard Baseline</div>
    ${comparisonBlock}
  </div>`;
}
