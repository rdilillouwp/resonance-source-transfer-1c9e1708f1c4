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
import { buildInternalAssessment } from "./assessment-orchestrator";
import { assemblePublicResponse } from "./public-response-assembler";
import {
  deriveContextKey,
  type CalibrationProfileSnapshot,
} from "@shared/calibration-contract";
import { deriveContextInputsFromSession } from "../calibration/profile-updater";
import type {
  PublicResponse,
  DisagreementCandidate,
  DisagreementDecisiveFactor,
  ReversibilityClass,
} from "@shared/canonical-types";
import { readBestDecisionPayloadFromUnknown, logPipelinePreserveTriple } from "@shared/best-decision-payload";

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

  // Task #817: classifier + challenge detector + answerability evaluator
  // + shadow emitters all live behind `buildInternalAssessment` so the
  // E2E validation suites exercise the same orchestrator we run here.
  const assessment = buildInternalAssessment({
    prompt: promptText,
    adaptiveIntelligence: ai,
    shadowInputs: {
      constraints: rawConstraints,
      contradictions: rawContradictions,
      groundingSources: rawGroundingSources,
      insufficiencyGaps: rawInsufficiency,
      selfCorrection: rawSelfCorrection,
      inevitability: rawInevitability,
    },
  });

  // Task #964: surface preserved top-two candidates + their resolution from
  // adaptive intelligence so the assembler can run the disagreement detector.
  const topTwoCandidates = readTopTwoCandidates(ai);
  if (topTwoCandidates) assessment.topTwoCandidates = topTwoCandidates;
  const disagreementResolution = readDisagreementResolution(ai);

  // Task #967: load the calibration profile for this run's context_key.
  // The assembler decides whether to honor it (sparse / noisy → skip).
  const calibrationProfile = await loadCalibrationProfileForSession(session);

  // Task #989: surface the synthesizer's frozen bestDecisionPayload so the
  // assembler can recover from filter-induced answer loss without collapsing
  // to honest_failure.
  const bestDecisionPayload = readBestDecisionPayloadFromUnknown(ai.bestDecisionPayload);

  const finalResponse = assemblePublicResponse(assessment, synthesized, {
    disagreementResolution,
    calibrationProfile,
    bestDecisionPayload,
  });

  // Per-run preservation triple: raw synthesis → parsed snapshot →
  // rendered answer. Persists to the run logs so a regression in
  // preservation can be diagnosed by grepping the run id.
  try {
    logPipelinePreserveTriple({
      runId: String(sessionId),
      rawSynthesis: synthesized ?? "",
      parsedSnapshot: bestDecisionPayload,
      finalRendered: finalResponse?.answer ?? "",
    });
  } catch {
    // Telemetry must never break a successful response.
  }

  return finalResponse;
}

async function loadCalibrationProfileForSession(
  session: { routeFamily?: string | null; adaptiveIntelligence?: unknown },
): Promise<CalibrationProfileSnapshot | null> {
  try {
    const inputs = deriveContextInputsFromSession(session);
    const contextKey = deriveContextKey({
      decisionType: inputs.decisionType,
      evidence: inputs.evidence,
      reversibility: inputs.reversibility,
    });
    const row = await storage.getDecisionCalibrationProfile(contextKey);
    if (!row) return null;
    return {
      contextKey: row.contextKey,
      totalRuns: row.totalRuns,
      resolvedRuns: row.resolvedRuns,
      heldRate: row.heldRate,
      falsifiedRate: row.falsifiedRate,
      disagreementRate: row.disagreementRate,
      avgVerifiedRatio: row.avgVerifiedRatio,
      avgAssumptionsRatio: row.avgAssumptionsRatio,
      avgInferredRatio: row.avgInferredRatio,
      avgReversibilityClass: (row.avgReversibilityClass as ReversibilityClass | null) ?? null,
    };
  } catch (err) {
    console.error("[CALIBRATION] failed to load profile:",
      err instanceof Error ? err.message : String(err));
    return null;
  }
}

function readTopTwoCandidates(
  ai: Record<string, unknown>,
): DisagreementCandidate[] | null {
  const raw = ai.topTwoCandidates;
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: DisagreementCandidate[] = [];
  for (const c of raw) {
    if (!c || typeof c !== "object") continue;
    const o = c as Record<string, unknown>;
    const decision = typeof o.decision === "string" ? o.decision : null;
    const reasoning = typeof o.reasoning === "string" ? o.reasoning : null;
    const confidence = typeof o.confidence === "number" ? o.confidence : null;
    if (!decision || !reasoning || confidence === null) continue;
    out.push({
      decision,
      reasoning,
      confidence,
      passesValidation: o.passesValidation === true,
      decisiveFactor: isDecisiveFactor(o.decisiveFactor) ? o.decisiveFactor : null,
    });
  }
  return out.length > 0 ? out : null;
}

function readDisagreementResolution(
  ai: Record<string, unknown>,
): { resolution?: string | null; decisiveFactor?: DisagreementDecisiveFactor | null } | undefined {
  const raw = ai.disagreementResolution;
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  return {
    resolution: typeof o.resolution === "string" ? o.resolution : null,
    decisiveFactor: isDecisiveFactor(o.decisiveFactor) ? o.decisiveFactor : null,
  };
}

function isDecisiveFactor(v: unknown): v is DisagreementDecisiveFactor {
  return v === "risk" || v === "timing" || v === "reversibility" || v === "cost" || v === "evidence";
}
