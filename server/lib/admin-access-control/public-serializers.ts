import { ADMIN_ONLY_FIELDS } from "./public-dto";
import { validateNoAdminLeak } from "./validators";

const BUNDLE_ALLOWED_TOP_LEVEL_KEYS = new Set([
  "sessionId",
  "generatedAt",
  "asset",
  "analysisProfile",
  "literalObservation",
  "symbolicInterpretation",
  "copyVariants",
  "titleSuggestions",
  "tagBlocks",
  "identityStatus",
  "legalTier",
  "psychologicalProfile",
]);

export function serializeBundleForPublic(bundle: unknown): Record<string, unknown> {
  if (!bundle || typeof bundle !== "object") {
    return {};
  }

  const raw = bundle as Record<string, unknown>;
  const output: Record<string, unknown> = {};

  for (const key of Object.keys(raw)) {
    if (BUNDLE_ALLOWED_TOP_LEVEL_KEYS.has(key)) {
      output[key] = raw[key];
    }
  }

  const serialized = JSON.stringify(output);
  validateNoAdminLeak(serialized);

  return output;
}

const SESSION_VIEW_ALLOWED_KEYS = new Set([
  "sessionId",
  "status",
  "isAdmin",
  "createdAt",
  "routeProfile",
  "routeDepthLabel",
  "standardOutput",
  "userInput",
  "protocolOutput",
  "displayMode",
  "renderedCompressionLevel",
  "integrityScore",
  "certificationTier",
  "proof",
  "phaseTimeline",
  "totalRetries",
  "externalConstraintRetries",
  "contentRetries",
  "completedCount",
  "routePhaseCount",
  "routePhaseIds",
  "hardlockReason",
  "priorSessionId",
  "autoCorrected",
  "autoCorrectionNote",
  "trustSignals",
  "selfCorrectionReport",
  "outputStatus",
  "deliveryState",
  "failureReason",
  "reportState",
  "reportSummary",
  // Task #746: plain-language certification depth
  "certificationDepth",
  "certificationStatusLabel",
  "certificationStatusDetail",
  "certificationPendingChecks",
  "finalPublicAnswerSource",
  "finalPublicAnswerResolverVersion",
  // Task #685: clarification notice
  "clarificationRecord",
  // Task #754: baseline reproducibility + comparison-panel asymmetry disclosure
  "baselineSourceType",
  "baselineConfig",
  "comparisonFormattingNote",
  // Task #753: trust degradation
  "trustClass",
  "fallenBackLayers",
  "degradationSummary",
  // Task #766: shareable verify URL fields (owner-visible only because the
  // session-view payload is gated by ownership). The values themselves are not
  // sensitive — verificationId is already surfaced on /verify and isPublic is
  // a boolean.
  "verificationId",
  "isPublic",
  "publicShowPrompt",
  // Task #911: canonical three-tier delivery assessment (CERTIFIED/PROVISIONAL/FAILED)
  "terminalAssessment",
  // Task #834: required-sections gap signal (advisory, non-blocking)
  "partialOutput",
  // Task #1080: canonical V2 publication-state vocabulary
  // (certified/advisory/withheld/failed/unknown). The /view route's
  // belt-and-suspenders guard snaps responsePayload.publicationState
  // into this vocabulary before res.json; it would be silently dropped
  // here on the non-admin path and surface as `null` in the wire payload
  // unless this serializer also lets it through. publicationReasonCode
  // is the matching reason-code companion field that downstream UI
  // surfaces use to disambiguate between e.g. ADVISORY_R6_FIELD_PROJECTION_GAP
  // and other advisory triggers — already non-sensitive, code-only.
  "publicationState",
  "publicationReasonCode",
  // Task #888: canonical public-facing fields driven by the structural
  // governance layer. publicState is the 3-state public verdict from
  // translateToPublic. failureSummary / failureReasons / deliverable /
  // scenarios / nextSteps / confidenceScore drive the Run Outcome card
  // and the Incident Receipt. All are public-translated server-side.
  "publicState",
  "confidenceScore",
  "failureSummary",
  "failureReasons",
  "deliverable",
  "scenarios",
  "nextSteps",
  "runId",
  // Task #992: canonical Public Outcome — single source of truth for the
  // three user-visible terminal kinds (delivered_certified /
  // delivered_advisory / withheld_refused). Both the in-memory shape
  // (publicOutcome) and the export-block shape (public_outcome) must
  // survive non-admin serialization, otherwise the resolver is invisible
  // to the actual public surface and every downstream surface drifts
  // back to legacy heuristics.
  "publicOutcome",
  "public_outcome",
]);

const SESSION_STATUS_ALLOWED_KEYS = new Set([
  "sessionId",
  "status",
  "phase",
  "totalPhases",
  "progress",
  "startedAt",
  "currentPhaseName",
  "error",
  "output",
  "standardOutput",
  "protocolOutput",
  "completedAt",
  "recentConstraint",
  "phaseRetries",
  "externalConstraintRetries",
  "phaseTimeline",
  "integrityScore",
  "routeDepthLabel",
  "displayMode",
  "certificationTier",
  "tier",
  "hardlockReason",
  "isHardlocked",
  "isReviewable",
  "autoCorrected",
  "autoCorrectionNote",
  "selfCorrectionReport",
  "structureBlocks",
  "provider",
  "proof",
  "routePhaseCount",
  "routePhaseIds",
  "inputContentType",
  "priorSessionId",
  "trustSignals",
  "completedCount",
  "effectiveCompletedCount",
  "effectiveTotalPhases",
  "totalRetries",
  "contentRetries",
  "executionTrace",
  "serverStartedAt",
  "serverCompletedAt",
  "runDurationMs",
  "currentPhaseIndex",
  "knowledgeGapDetected",
  "timeline",
  "qualityGatePassed",
  "standardLoading",
  "standardError",
  "protocolComplete",
  "synthesisInProgress",
  // Whether the synthesis stage actually began. This distinguishes an
  // interrupted run from a synthesis failure without exposing internal data.
  "synthesisAttempted",
  "estimatedCostUsd",
  "estimatedWaterMl",
  "remainingPhaseIds",
  "synthesisPassed",
  "outputStatus",
  "deliveryState",
  "finalStatus",
  "failureReason",
  "reportState",
  "reportSummary",
  // Task #1080: canonical V2 publication-state vocabulary must also
  // survive the live status-polling endpoint, otherwise the UI sees
  // `publicationState` flicker between null (during polling) and
  // present (once the final /view payload loads). Cross-surface parity
  // with SESSION_VIEW_ALLOWED_KEYS — same justification (canonical V2
  // vocabulary, code-only reason codes, no PII).
  "publicationState",
  "publicationReasonCode",
  // Task #746: plain-language certification depth
  "certificationDepth",
  "certificationStatusLabel",
  "certificationStatusDetail",
  "certificationPendingChecks",
  "finalPublicAnswerSource",
  "finalPublicAnswerResolverVersion",
  "synthesisFailureReason",
  "emergencyFallbackOutput",
  "emergencyFallbackLabel",
  "synthesisRetryCount",
  "synthesisRetryOutcome",
  // Task #757: live, sanitized synthesis substep progress for non-admin users
  "synthesisProgressSteps",
  // Task #754: baseline reproducibility config + comparison-panel asymmetry
  // disclosure exposed to the live status endpoint so the home comparison
  // panel can drive the "Reproduce baseline" UI for non-admin users.
  "baselineSourceType",
  "baselineConfig",
  "comparisonFormattingNote",
  // Task #753: trust degradation
  "trustClass",
  "fallenBackLayers",
  "degradationSummary",
  // Task #834: required-sections gap signal (advisory, non-blocking)
  "partialOutput",
  // Task #888: canonical public-facing fields (mirror of view allowlist).
  "publicState",
  "confidenceScore",
  "failureSummary",
  "failureReasons",
  "deliverable",
  "scenarios",
  "nextSteps",
  "runId",
  // Task #911: canonical three-tier delivery assessment (CERTIFIED/PROVISIONAL/FAILED)
  "terminalAssessment",
  "verificationId",
  // Task #1178: redacted suppressed-candidate count. Non-negative integer or
  // null — no token list, no bodies, no reason classifier. The COUNT alone
  // does not leak the suppressed content (which is the whole point of
  // suppression); admin/audit surfaces continue to receive the full array.
  "suppressedCandidatesCount",
  // Task #992: canonical Public Outcome must also survive non-admin
  // status-endpoint serialization so live-polling surfaces stay aligned
  // with the /view payload's outcome resolution.
  "publicOutcome",
  "public_outcome",
]);

const OBJECTIVE_SCORES_ALLOWED_KEYS = new Set([
  "verdict",
  "baseline",
  "protocol",
  "decisiveFactors",
  "explanation",
  "score",
  "outcome",
  "pros",
  "cons",
  "outcomeScore",
  "processScore",
]);

const REPORT_ALLOWED_KEYS = new Set([
  "sections",
  "metadata",
]);

const REPORT_METADATA_ALLOWED_KEYS = new Set([
  "phaseCount",
  "routeProfile",
  "runtimeDuration",
  "status",
  "executionMode",
  "riskLevel",
]);

const PROOF_PAYLOAD_ALLOWED_KEYS = new Set([
  "sessionId",
  "status",
  "proof",
  "publicationId",
  "publicationBodySha256",
  "publicationState",
]);

const COMPARATIVE_ANALYSIS_ALLOWED_KEYS = new Set([
  "structured",
  "analysis",
  "bullets",
]);

export function serializeSessionViewForPublic(payload: Record<string, unknown>, overrideIsAdmin?: boolean): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(payload)) {
    if (SESSION_VIEW_ALLOWED_KEYS.has(key)) {
      output[key] = payload[key];
    }
  }
  output.isAdmin = overrideIsAdmin === true ? true : false;
  return output;
}

export function serializeSessionStatusForPublic(payload: Record<string, unknown>): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(payload)) {
    if (SESSION_STATUS_ALLOWED_KEYS.has(key)) {
      output[key] = payload[key];
    }
  }
  return output;
}

export function serializeObjectiveScoresForPublic(scores: unknown): unknown {
  if (!scores || typeof scores !== "object") return scores;
  const raw = scores as Record<string, unknown>;
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    if (OBJECTIVE_SCORES_ALLOWED_KEYS.has(key)) {
      output[key] = raw[key];
    }
  }
  return output;
}

export function serializeReportForPublic(report: Record<string, unknown>): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(report)) {
    if (REPORT_ALLOWED_KEYS.has(key)) {
      output[key] = report[key];
    }
  }
  if (output.metadata && typeof output.metadata === "object") {
    const rawMeta = output.metadata as Record<string, unknown>;
    const safeMeta: Record<string, unknown> = {};
    for (const key of Object.keys(rawMeta)) {
      if (REPORT_METADATA_ALLOWED_KEYS.has(key)) {
        safeMeta[key] = rawMeta[key];
      }
    }
    output.metadata = safeMeta;
  }
  return output;
}

export function serializeProofPayloadForPublic(payload: Record<string, unknown>): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(payload)) {
    if (PROOF_PAYLOAD_ALLOWED_KEYS.has(key)) {
      output[key] = payload[key];
    }
  }
  return output;
}

export function serializeComparativeAnalysisForPublic(payload: Record<string, unknown>): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(payload)) {
    if (COMPARATIVE_ANALYSIS_ALLOWED_KEYS.has(key)) {
      output[key] = payload[key];
    }
  }
  return output;
}

export function stripAdminFieldsDeep(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj;

  if (Array.isArray(obj)) {
    return obj.map(item => stripAdminFieldsDeep(item));
  }

  if (typeof obj === "object") {
    const record = obj as Record<string, unknown>;
    const result: Record<string, unknown> = {};

    for (const key of Object.keys(record)) {
      if (ADMIN_ONLY_FIELDS.includes(key)) {
        continue;
      }
      result[key] = stripAdminFieldsDeep(record[key]);
    }

    return result;
  }

  return obj;
}

const AI_SUMMARY_ALLOWED_KEYS = new Set([
  "structured",
  "analysis",
  "summary",
  "sessionId",
]);

const AI_SUMMARY_ANALYSIS_ALLOWED_KEYS = new Set([
  "standard",
  "protocol",
  "verdict",
]);

const AI_SUMMARY_SIDE_ALLOWED_KEYS = new Set([
  "pros",
  "cons",
  "score",
]);

export function serializeAiSummaryForPublic(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== "object") return {};
  const raw = data as Record<string, unknown>;
  const output: Record<string, unknown> = {};

  for (const key of Object.keys(raw)) {
    if (!AI_SUMMARY_ALLOWED_KEYS.has(key)) continue;
    if (key === "analysis" && raw[key] && typeof raw[key] === "object") {
      const analysis = raw[key] as Record<string, unknown>;
      const cleanAnalysis: Record<string, unknown> = {};
      for (const aKey of Object.keys(analysis)) {
        if (!AI_SUMMARY_ANALYSIS_ALLOWED_KEYS.has(aKey)) continue;
        if ((aKey === "standard" || aKey === "protocol") && analysis[aKey] && typeof analysis[aKey] === "object") {
          const side = analysis[aKey] as Record<string, unknown>;
          const cleanSide: Record<string, unknown> = {};
          for (const sKey of Object.keys(side)) {
            if (AI_SUMMARY_SIDE_ALLOWED_KEYS.has(sKey)) {
              cleanSide[sKey] = side[sKey];
            }
          }
          cleanAnalysis[aKey] = cleanSide;
        } else {
          cleanAnalysis[aKey] = analysis[aKey];
        }
      }
      output[key] = cleanAnalysis;
    } else {
      output[key] = raw[key];
    }
  }
  return output;
}

export function enforcePublicResponse(data: unknown): unknown {
  const stripped = stripAdminFieldsDeep(data);

  const serialized = JSON.stringify(stripped);
  validateNoAdminLeak(serialized);

  return stripped;
}
