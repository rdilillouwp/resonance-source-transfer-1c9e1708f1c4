import { intakeEvidence, evaluateEvidence, generateCredibilityReportForSession, type CredibilityReport } from "./credibility-engine";
import { logSessionEvent } from "../audit-logger";
import type { EcpeSourceType, EcpeEvidenceType } from "@shared/schema";

export interface EcpeInterceptionResult {
  evidenceId: number;
  report: CredibilityReport | null;
  gatedClaims: Array<{
    claimId: number;
    reasoningWeight: number;
    eliminationEligible: boolean;
    memoryEligible: boolean;
    gatePass: boolean;
  }>;
  quarantined: boolean;
  telemetryOverrideCount: number;
}

export async function runEcpeInterception(
  sessionId: number,
  phaseOutput: string,
  phaseId: string
): Promise<EcpeInterceptionResult> {
  const runId = `RUN-${sessionId.toString().padStart(5, "0")}`;

  const sourceType: EcpeSourceType = "SystemGenerated";
  const evidenceType: EcpeEvidenceType = "ComputationalResult";

  const claims = extractClaimsFromOutput(phaseOutput);

  const evidence = await intakeEvidence({
    sessionId,
    runId,
    sourceType,
    evidenceType,
    rawContent: phaseOutput,
    sourceMetadata: {
      phaseId,
      generatedAt: new Date().toISOString(),
      pipeline: "core",
      interceptionPoint: `post_${phaseId}`,
    },
    claims: claims.length > 0 ? claims : undefined,
  });

  const { report, telemetryOverrides } = await evaluateEvidence(evidence.id);

  const gatedClaims = (report?.claims ?? []).map(c => ({
    claimId: c.claimId,
    reasoningWeight: c.reasoningWeight,
    eliminationEligible: c.eliminationEligible,
    memoryEligible: c.memoryEligible,
    gatePass: c.reasoningWeight >= 0.30,
  }));

  logSessionEvent(sessionId, "ecpe_pipeline_interception", {
    phase_id: phaseId,
    evidence_id: evidence.id,
    claim_count: claims.length || 1,
    gated_claim_count: gatedClaims.filter(c => c.gatePass).length,
    rejected_claim_count: gatedClaims.filter(c => !c.gatePass).length,
    telemetry_override_count: telemetryOverrides.length,
    report: report ? {
      claim_summaries: report.claims.map(c => ({
        claim_id: c.claimId,
        credibility: c.baseCredibilityScore,
        strength: c.strengthScore,
        weight: c.reasoningWeight,
        elimination_eligible: c.eliminationEligible,
        memory_eligible: c.memoryEligible,
        gate_pass: c.reasoningWeight >= 0.30,
      })),
    } : null,
  }).catch(err => console.error("[audit-logger] write failed", { sessionId, phase: phaseId, err }));

  return {
    evidenceId: evidence.id,
    report,
    gatedClaims,
    quarantined: evidence.isQuarantined,
    telemetryOverrideCount: telemetryOverrides.length,
  };
}

export async function intakeEvidenceOnly(
  sessionId: number,
  phaseOutput: string,
  phaseId: string
): Promise<number> {
  const runId = `RUN-${sessionId.toString().padStart(5, "0")}`;
  const sourceType: EcpeSourceType = "SystemGenerated";
  const evidenceType: EcpeEvidenceType = "ComputationalResult";
  const claims = extractClaimsFromOutput(phaseOutput);

  const evidence = await intakeEvidence({
    sessionId,
    runId,
    sourceType,
    evidenceType,
    rawContent: phaseOutput,
    sourceMetadata: {
      phaseId,
      generatedAt: new Date().toISOString(),
      pipeline: "core",
      interceptionPoint: `intake_${phaseId}`,
    },
    claims: claims.length > 0 ? claims : undefined,
  });

  logSessionEvent(sessionId, "ecpe_evidence_intake_phase", {
    phase_id: phaseId,
    evidence_id: evidence.id,
    claim_count: claims.length || 1,
  }).catch(err => console.error("[audit-logger] write failed", { sessionId, phase: phaseId, err }));

  return evidence.id;
}

function extractClaimsFromOutput(output: string): Array<{
  claimText: string;
  claimType: string;
  sourceAttribution?: string;
}> {
  const claims: Array<{
    claimText: string;
    claimType: string;
    sourceAttribution?: string;
  }> = [];

  const sections = output.split(/^#{1,3}\s+/m).filter(s => s.trim().length > 50);

  for (const section of sections.slice(0, 10)) {
    const lines = section.split("\n").filter(l => l.trim().length > 0);
    const heading = lines[0]?.trim() || "Untitled";
    const content = lines.slice(1).join(" ").trim();

    if (content.length < 30) continue;

    let claimType = "descriptive";
    if (/\b(cause|because|result|leads?\s+to|due\s+to)\b/i.test(content)) claimType = "causal";
    else if (/\b(correlat|associat|relat)\b/i.test(content)) claimType = "correlational";
    else if (/\b(predict|forecast|will\s+be|expect)\b/i.test(content)) claimType = "predictive";
    else if (/\b(better|worse|superior|inferior|compare|versus)\b/i.test(content)) claimType = "comparative";

    claims.push({
      claimText: content.slice(0, 2000),
      claimType,
      sourceAttribution: `Phase output: ${heading.slice(0, 100)}`,
    });
  }

  return claims;
}
