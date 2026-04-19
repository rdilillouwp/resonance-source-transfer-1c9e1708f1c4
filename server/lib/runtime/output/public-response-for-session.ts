// Helper: build a typed PublicResponse from a persisted session.
//
// Extracted from `server/routes.ts` (Task #816) so the new public-output
// path can be reused across the user-facing endpoints — session fetch
// (`/api/public/session/:id/view`), certificate verify
// (`/api/certificates/verify/:certificateHash`), and certificate JSON
// (`/api/certificates/:sessionId`) — without duplicating the assessment
// scaffolding that the dedicated `/api/sessions/:id/public-response`
// endpoint already runs.
//
// Behavior:
//   - Returns `null` when the `PUBLIC_RESPONSE_V2` feature flag is OFF.
//   - Returns `null` when the session does not exist or no generator is
//     registered for the selected response mode (the assembler decides).
//   - Otherwise returns a typed `PublicResponse` produced by
//     `assemblePublicResponse`, which already runs the banned-language /
//     naked-estimate filters and collapses to honest_failure on hits.
//
// Callers are expected to attach the result as a `publicResponse` field
// on their response payload when present, and to fall back to the legacy
// sanitizer-chain output when it is `null`.

import { storage } from "../../../storage";
import { featureFlags } from "../feature-flags";
import { classifyPromptComplexity } from "./prompt-complexity-classifier";
import { detectChallengeFindings } from "./challenge-detector";
import { evaluateAnswerability } from "./answerability-evaluator";
import { buildShadowAssessmentFields } from "./shadow-feature-emitters";
import { assemblePublicResponse } from "./public-response-assembler";
import type { PublicResponse, InternalAssessment } from "@shared/canonical-types";

export async function buildPublicResponseForSession(
  sessionId: number,
): Promise<PublicResponse | null> {
  if (!featureFlags.publicResponseV2) return null;
  if (!Number.isFinite(sessionId)) return null;

  const session = await storage.getSession(sessionId);
  if (!session) return null;

  const ai = (session.adaptiveIntelligence as Record<string, unknown> | null) || {};
  const synthesized = (session.synthesizedOutput as string | null) || null;

  const sessionLogs = await storage.getAuditLogs(sessionId);
  const inputLog = sessionLogs.find(l => l.action === "session_input");
  const promptText =
    ((inputLog?.details as { prompt?: string } | null)?.prompt) ||
    (inputLog?.prompt as string | undefined) ||
    "";

  const complexityResult = classifyPromptComplexity(promptText);
  const challengeFindings = detectChallengeFindings(promptText);

  const groundingCoverage = Number((ai.groundingCoverageRatio as number | undefined) ?? 0.5);
  const strongGrounding = Number((ai.strongGroundingRatio as number | undefined) ?? 0.4);
  const answerability = evaluateAnswerability({
    groundingCoverageRatio: groundingCoverage,
    strongGroundingRatio: strongGrounding,
    verificationFailures: Number((ai.verificationFailures as number | undefined) ?? 0),
    criticalUnverified: Number((ai.criticalUnverified as number | undefined) ?? 0),
    contradictionSeverity:
      ((ai.contradictionSeverity as string | undefined) as "none" | "minor" | "major" | "blocking") ?? "none",
    missingCriticalInputs: (ai.missingCriticalInputs as string[] | undefined) ?? [],
    conclusionStability:
      ((ai.conclusionStability as string | undefined) as "stable" | "fluctuating" | "unstable") ?? "stable",
    externalEvidenceRequiredAndMissing: !!(ai.externalEvidenceRequiredAndMissing as boolean | undefined),
  });

  const rawConstraints = (() => {
    const cs = ai.constraintSelection as Record<string, unknown> | undefined;
    if (cs && Array.isArray(cs.candidates)) {
      return (cs.candidates as Array<Record<string, unknown>>).map(c => ({
        description: typeof c.description === "string"
          ? c.description
          : (typeof c.constraint === "string" ? c.constraint : null),
        canonicalLabel: typeof c.canonicalLabel === "string" ? c.canonicalLabel : null,
        category: typeof c.category === "string" ? c.category : null,
      }));
    }
    if (Array.isArray(ai.constraints)) {
      return (ai.constraints as Array<unknown>).map(c =>
        typeof c === "string"
          ? { description: c }
          : ((c as Record<string, unknown>) as {
              description?: string | null;
              canonicalLabel?: string | null;
              category?: string | null;
            }),
      );
    }
    return null;
  })();

  const rawContradictions = (() => {
    if (Array.isArray(ai.contradictionFlags)) {
      return (ai.contradictionFlags as Array<Record<string, unknown>>).map(f => ({
        tension: typeof f.tension === "string" ? f.tension : null,
        assumptionMade: typeof f.assumptionMade === "string" ? f.assumptionMade : null,
        alternativeInterpretation:
          typeof f.alternativeInterpretation === "string" ? f.alternativeInterpretation : null,
      }));
    }
    const preScan = sessionLogs.find(l => l.action === "prescan_summary");
    if (preScan && preScan.details && typeof preScan.details === "object") {
      const det = preScan.details as { contradictions?: Array<{ id: string; text: string }> };
      if (Array.isArray(det.contradictions)) {
        return det.contradictions.map(c => ({
          tension: c.text,
          assumptionMade: null,
          alternativeInterpretation: null,
        }));
      }
    }
    return null;
  })();

  const rawGroundingSources = Array.isArray(ai.groundingTopSources)
    ? ((ai.groundingTopSources as unknown[]).filter(x => typeof x === "string") as string[])
    : null;

  const rawInsufficiency = Array.isArray(ai.insufficiencyNotes)
    ? ((ai.insufficiencyNotes as unknown[]).filter(x => typeof x === "string") as string[])
    : null;

  const selfCorrectionLog = sessionLogs.find(l => l.action === "self_correction");
  const rawSelfCorrection =
    selfCorrectionLog && selfCorrectionLog.details && typeof selfCorrectionLog.details === "object"
      ? (() => {
          const det = selfCorrectionLog.details as Record<string, unknown>;
          const changed = !!det.auto_corrected && det.execution_path === "AUTO_CORRECTED_EXECUTION";
          return changed
            ? {
                correctionChangedOutcome: true,
                recoveryReason: typeof det.recovery_reason === "string" ? det.recovery_reason : null,
                rejectedFraming:
                  typeof det.rejected_framing === "string" ? (det.rejected_framing as string) : null,
              }
            : null;
        })()
      : null;

  const inevitabilityLog = sessionLogs.find(l => l.action === "inevitability_gate");
  const rawInevitability =
    inevitabilityLog && inevitabilityLog.details && typeof inevitabilityLog.details === "object"
      ? (() => {
          const det = inevitabilityLog.details as Record<string, unknown>;
          return {
            decisionInevitable: !!det.decisionInevitable,
            inevitabilityReason:
              typeof det.inevitabilityReason === "string" ? det.inevitabilityReason : null,
            dominantConstraintSummary:
              typeof det.dominantConstraintSummary === "string"
                ? det.dominantConstraintSummary
                : null,
          };
        })()
      : null;

  const shadowFields = buildShadowAssessmentFields({
    constraints: rawConstraints,
    contradictions: rawContradictions,
    groundingSources: rawGroundingSources,
    insufficiencyGaps: rawInsufficiency,
    selfCorrection: rawSelfCorrection,
    inevitability: rawInevitability,
  });

  const assessment: InternalAssessment = {
    complexity: complexityResult.complexity,
    answerability: answerability.band,
    supportSignals: answerability.supportSignals,
    weaknessSignals: answerability.weaknessSignals,
    missingInputs: answerability.missingInputs,
    challengeFindings,
    ...(answerability.blockedConclusion ? { blockedConclusion: answerability.blockedConclusion } : {}),
    ...shadowFields,
  };

  return assemblePublicResponse(assessment, synthesized);
}
