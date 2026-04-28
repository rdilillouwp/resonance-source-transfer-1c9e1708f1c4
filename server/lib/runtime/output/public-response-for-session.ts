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
import {
  readBestDecisionPayloadFromUnknown,
  recoverFromSnapshot,
  logPipelinePreserveTriple,
} from "@shared/best-decision-payload";
import { pickPublicAnswerSource } from "@shared/source-precedence";
import {
  truthIntegrityGateWithLegacySource,
  formatTruthIntegrityLogLine,
} from "@shared/truth-integrity";
import { repairNakedEstimates } from "./banned-language-filter";
import { containsBannedLanguage } from "./banned-language-filter";
import { containsNakedEstimate } from "./banned-language-filter";
import { coerceTerminalState } from "@shared/terminal-state";

/**
 * Extract the canonical publication state from a persisted session row.
 *
 * Order of precedence:
 *   1. `session.finalStatus` — the durable column written by the
 *      orchestrator at terminal close. Coerced through
 *      `coerceTerminalState` so legacy upper-case values
 *      ("CERTIFIED" / "PROVISIONAL" / "FAILED") still map to the
 *      canonical lowercase set.
 *   2. `session.terminalAssessment.delivery_tier` — the embedded
 *      assessment payload, used as a fallback when the column is null
 *      (some legacy rows persist the canonical state only there).
 *
 * Returns `null` when neither source carries a recognizable canonical
 * state — in which case the assembler falls back to the answerability-
 * driven posture mapping. Exported for testability.
 */
export function extractCanonicalPublicationState(
  session: { finalStatus?: unknown; terminalAssessment?: unknown },
): import("@shared/terminal-state").TerminalState | null {
  const fromFinalStatus = coerceTerminalState(session.finalStatus);
  if (fromFinalStatus) return fromFinalStatus;
  const ta = session.terminalAssessment as { delivery_tier?: unknown } | null | undefined;
  return coerceTerminalState(ta?.delivery_tier);
}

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

  // ── Task #1140: source-precedence ladder ─────────────────────────────────
  // The historical behaviour read `session.synthesizedOutput` raw and handed
  // it to the assembler. When the synthesis ladder degraded to the canned
  // "no usable answer" envelope (or emitted a body that was substantively
  // unfit), the assembler had nothing to fall back to and the user saw a
  // refusal even though the baseline carried a perfectly serviceable
  // answer. Per the live-battery audit (2026-04-27 prompts 3, 7, 12) the
  // contract is: pick the FIRST substantive-safe body in the ladder
  //   synthesizedOutput → standardOutput → snapshot recovery → null.
  // Selection runs through `pickPublicAnswerSource` which sanitizes,
  // repairs naked estimates locally, and rejects the canned envelope.
  const baseline = (session.standardOutput as string | null) || null;
  const snapshotRecovery = recoverFromSnapshot(bestDecisionPayload);
  const advisoryRecovery = snapshotRecovery.recoverable && snapshotRecovery.answer
    ? snapshotRecovery.answer
    : null;
  // Task #1149: the source ladder is now wrapped by the truth integrity
  // arbitration layer. The gate runs claim-overlap arbitration across
  // all viable candidates (synth / baseline / recovery), validates
  // coherence, and returns a body together with locked posture +
  // confidence. The legacy `pickPublicAnswerSource` ladder is still
  // executed (inside the wrapper) so the existing `[PUBLIC-FALLBACK]`
  // diagnostic line continues to land. Downstream may further
  // DOWNGRADE posture — never upgrade past the gate's ceiling.
  const validatorOptions = {
    bannedLanguagePredicate: containsBannedLanguage,
    nakedEstimateRepair: (s: string) => repairNakedEstimates(s).text,
    nakedEstimatePredicate: containsNakedEstimate,
  };
  const gateResult = truthIntegrityGateWithLegacySource({
    synth: synthesized,
    baseline,
    advisoryRecovery,
    refusalEnvelope: null, // assembler's honest_failure path is the refusal
    validatorOptions,
  });
  const sourceSelection = gateResult.legacySource;

  // Diagnostic line — landed exactly once per request, regardless of
  // which arm wins. We deliberately do NOT log a body sample to keep
  // user-content out of operational logs (PII / data-exposure risk).
  // The chosen source + length + per-source rejection reasons give
  // enough signal to debug fallback decisions without leaking content.
  // Architect-fix (2026-04-28): structured destructive-fallback diag
  // line. For each candidate source we emit ok / rule (the rejection
  // reason from pickPublicAnswerSource) / trigger (the literal token
  // the rejection rule fired on, if any) / len (input length). The
  // chosen source is named explicitly. No body sample is included to
  // keep user content out of operational logs.
  const synthDiag = sourceSelection.diagnostics.synth;
  const baseDiag = sourceSelection.diagnostics.baseline;
  const advDiag = sourceSelection.diagnostics.advisoryRecovery;
  console.log(
    `[PUBLIC-FALLBACK] site=for-session session=${sessionId} chose=${sourceSelection.source} chosenLen=${sourceSelection.body.length} ` +
      `synth.ok=${synthDiag.ok} synth.rule=${synthDiag.reason ?? "none"} synth.trigger=${JSON.stringify((synthDiag.trigger ?? "").slice(0, 80))} synth.len=${(synthesized ?? "").length} ` +
      `baseline.ok=${baseDiag.ok} baseline.rule=${baseDiag.reason ?? "none"} baseline.trigger=${JSON.stringify((baseDiag.trigger ?? "").slice(0, 80))} baseline.len=${(baseline ?? "").length} ` +
      `advisoryRecovery.ok=${advDiag?.ok ?? "absent"} advisoryRecovery.rule=${advDiag?.reason ?? "none"} advisoryRecovery.trigger=${JSON.stringify((advDiag?.trigger ?? "").slice(0, 80))} advisoryRecovery.len=${(advisoryRecovery ?? "").length}`,
  );

  // Task #1149: structured `[TRUTH-INTEGRITY]` diagnostic. Emitted
  // exactly once per request, after the gate runs. The line is
  // formatted by `formatTruthIntegrityLogLine` so the locked Block G
  // schema is the single source of truth for field names and order;
  // any drift is caught at build time by the gate's unit tests.
  const tiMeta = gateResult.metadata;
  console.log(formatTruthIntegrityLogLine(String(sessionId), tiMeta));

  // ── Task #1140: canonical posture override ───────────────────────────────
  const canonicalState = extractCanonicalPublicationState(session);

  // Task #1149: the gate is the SOLE authority for the answer body
  // between source_selection and serialize — INCLUDING the WITHHOLD
  // path. We always hand `gateResult.body` to the assembler (never
  // `null`); on withhold the gate already returned the canonical
  // `buildWithheldFinalAnswer` envelope from
  // `shared/terminal-outcome.ts`. We deliberately do NOT re-condition
  // on `sourceSelection.source` here: re-introducing the legacy ladder
  // as a null-suppressor would let legacy viability override the
  // gate's verdict and silently re-open the source-ladder bypass that
  // this layer is non-bypassable to close.
  const chosenBody = gateResult.body;

  const finalResponse = assemblePublicResponse(assessment, chosenBody, {
    disagreementResolution,
    calibrationProfile,
    bestDecisionPayload,
    canonicalPublicationState: canonicalState,
    truthIntegrity: {
      postureCeiling: gateResult.posture,
      confidenceTier: gateResult.confidence,
      metadata: tiMeta,
    },
  });

  // Task #1149 Block F enforcement: on every WITHHOLD path the
  // serialized `answer` MUST be exactly the gate's canonical envelope
  // (the `buildWithheldFinalAnswer` body from shared/terminal-outcome.ts).
  // The assembler's `honest_failure` generator otherwise constructs its
  // own envelope from the `assessment` payload — that bypass is the
  // architectural violation Block F closes. Overlaying `gateResult.body`
  // here makes the gate the sole authority for externally visible
  // withhold text without disturbing the rest of the assembled
  // response (locked posture, confidence, ceilings, log lines).
  if (tiMeta.withheld && finalResponse) {
    finalResponse.answer = gateResult.body;
  }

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
