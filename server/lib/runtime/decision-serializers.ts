import type { DecisionState } from "./decision-state";
import { DecisionTerminalState, mapConfidenceScore, confidenceLabelToScore, resolveTerminalState, type TerminalStateResolution } from "./decision-state";
import { validatePublicSerializerBoundary } from "./decision-validators";
import { applySynthesisCorrectionLayer, buildCorrectionLayerErrorOutput } from "./synthesis-correction-layer";
import type { CorrectedOutput } from "./synthesis-correction-layer";
export type { CorrectedOutput } from "./synthesis-correction-layer";
import type { PublicDecisionDTO } from "../admin-access-control/public-dto";
import { validatePublicSerializerBoundaryStrict, validatePublicDecisionAllowlist } from "../admin-access-control/validators";

export interface StrictSerializationResult {
  output: string | null;
  serializerPassed: boolean;
  sharpeningFailed: boolean;
  sharpeningFallbackUsed: boolean;
  strictSerializerUsed: boolean;
  correctedFields: CorrectedOutput | null;
  reconciledConfidenceScore: number | null;
  failureReason: string | null;
}

export interface PublicDecisionOutput {
  decision: string;
  primaryRisk: string;
  why: string;
  reversalCondition: string;
  nextAction: string;
  confidence: string;
}

type _AssertPublicOutputMatchesDTO = PublicDecisionOutput extends PublicDecisionDTO ? true : never;
const _typeCheck: _AssertPublicOutputMatchesDTO = true as _AssertPublicOutputMatchesDTO;

function sanitizeForPublic(text: string): string {
  return text
    .replace(/^#{1,4}\s+SECTION\s+\d+[^\n]*/gm, "")
    .replace(/^#{1,4}\s+[A-Z][^\n]*/gm, "")
    .replace(/^SECTION\s+\d+[^\n]*/gm, "")
    .replace(/^(?:ACTIVE|RESOLVED)\s+CONSTRAINTS?:\s*None\s*/gm, "")
    .replace(/^-\s*(?:No dominant constraint|Confidence adjustment)[^\n]*/gm, "")
    .replace(/^(?:TIME-SENSITIVE|CONTRADICTIONS?):\s*[^\n]*/gm, "")
    .replace(/^RATIONALE\s*\(CONDENSED CORE\):\s*/gm, "")
    .replace(/════+/g, "")
    .replace(/\(family:\s*\w+\s*/g, "(")
    .replace(/^\s*\d+\.\s*(?=\S)/gm, "")
    .replace(/^None\s*$/gm, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function composePublicDecision(
  decisionState: DecisionState
): PublicDecisionOutput | null {
  if (!decisionState.finalDecision) {
    return null;
  }

  const why = buildWhySection(decisionState);
  const reversalCondition = buildReversalSection(decisionState);
  const nextAction = buildNextStepSection(decisionState);
  const confidence = buildConfidenceLabel(decisionState);

  if (!decisionState.primaryRisk?.trim()) {
    console.error("[PUBLIC-COMPOSER] Missing required field: primaryRisk");
    return null;
  }
  if (!why.trim()) {
    console.error("[PUBLIC-COMPOSER] Missing required field: why (no constraint basis)");
    return null;
  }
  if (!reversalCondition.trim()) {
    console.error("[PUBLIC-COMPOSER] Missing required field: reversalCondition");
    return null;
  }
  if (!nextAction.trim()) {
    console.error("[PUBLIC-COMPOSER] Missing required field: nextAction");
    return null;
  }

  const output: PublicDecisionOutput = {
    decision: sanitizeForPublic(decisionState.finalDecision),
    primaryRisk: sanitizeForPublic(decisionState.primaryRisk),
    why: sanitizeForPublic(why),
    reversalCondition: sanitizeForPublic(reversalCondition),
    nextAction: sanitizeForPublic(nextAction),
    confidence,
  };

  try {
    validatePublicSerializerBoundaryStrict(output);
    validatePublicDecisionAllowlist(output);
  } catch (e) {
    console.error("[PUBLIC-COMPOSER] Output boundary violation:", e);
    return null;
  }

  return output;
}

function buildWhySection(state: DecisionState): string {
  // WHY must equal dominantConstraint ONLY — no fallbacks to state.why or any other field
  if (state.dominantConstraint) {
    return state.dominantConstraint;
  }
  return "";
}

function buildReversalSection(state: DecisionState): string {
  const parts: string[] = [];

  if (state.stability.reversalThreshold) {
    parts.push(state.stability.reversalThreshold);
  }

  if (state.pressure.criticalFailureMode) {
    parts.push(state.pressure.criticalFailureMode);
  }

  const brokenAssumptions = state.assumptionStatus.assumptions
    .filter(a => a.critical && a.confidence === "low");
  if (brokenAssumptions.length > 0) {
    parts.push(`Key assumption at risk: ${brokenAssumptions[0].text}`);
  }

  if (parts.length === 0 && state.pressure.breakpoint) {
    parts.push(state.pressure.breakpoint);
  }

  return parts.join(" ");
}

function buildNextStepSection(state: DecisionState): string {
  if (state.execution.doThisNow) {
    return state.execution.doThisNow;
  }
  if (state.execution.doThisNext) {
    return state.execution.doThisNext;
  }
  if (state.execution.criticalActions.length > 0) {
    return state.execution.criticalActions[0];
  }
  return "";
}

function buildConfidenceLabel(state: DecisionState): string {
  return mapConfidenceScore(state.stability.confidenceScore);
}

function scanOutputForLeaks(output: string): string {
  const { validateNoAdminLeak, AdminDataLeakDetected } = require("../admin-access-control/validators");
  try {
    validateNoAdminLeak(output);
  } catch (e: unknown) {
    if (e instanceof AdminDataLeakDetected) {
      const errorMessage = e instanceof Error ? e.message : String(e);
      console.error(`[PUBLIC-SERIALIZER] ADMIN_DATA_LEAK_DETECTED in serialized output: ${errorMessage}`);
      throw e;
    }
    throw e;
  }
  return output;
}

export function serializePublicDecisionOutput(
  decisionState: DecisionState,
  integrity?: { unrecoverableCorruption: boolean; corruptionDetected: boolean; recoverySucceeded: boolean },
  options?: { decisionInevitable?: boolean },
): string {
  decisionState = stripSelectionTraceFromPublicOutput(decisionState);

  const resolution = resolveTerminalState(decisionState, integrity);

  if (resolution.blocksOutput) {
    console.warn(`[PUBLIC-SERIALIZER] Terminal state ${resolution.terminalState} blocks output (${resolution.outputBehavior}): ${resolution.reason}`);

    switch (resolution.outputBehavior) {
      case "conflict_notice":
        return scanOutputForLeaks(buildConflictNoticeOutput(decisionState, resolution));
      case "validation_failed":
      default:
        if (resolution.contractSignal === "FINAL_OUTPUT_VALIDATION_FAILED") {
          console.error(`[PUBLIC-SERIALIZER] Contract signal: ${resolution.contractSignal} for terminal state ${resolution.terminalState}`);
        }
        return buildCorrectionLayerErrorOutput(resolution.reason);
    }
  }

  if (resolution.outputBehavior === "structured_low_confidence") {
    console.log(`[PUBLIC-SERIALIZER] Terminal state ${resolution.terminalState}: emitting structured low-confidence output`);
    return scanOutputForLeaks(buildLowConfidenceOutput(decisionState));
  }

  const correctionResult = applySynthesisCorrectionLayer(decisionState, { decisionInevitable: options?.decisionInevitable });

  if (correctionResult.success && correctionResult.output) {
    console.log(`[PUBLIC-SERIALIZER] Synthesis correction layer applied successfully (${correctionResult.corrections.length} corrections)`);
    return scanOutputForLeaks(correctionResult.output);
  }

  if (correctionResult.hardFail) {
    const terminalLabel = correctionResult.terminalState
      ? ` [terminal: ${correctionResult.terminalState}]`
      : "";
    console.error(`[PUBLIC-SERIALIZER] Synthesis correction layer hard-failed${terminalLabel}:`, correctionResult.hardFailReason);
    console.warn("[PUBLIC-SERIALIZER] Correction layer exhausted — falling back to legacy serializer with valid decision state");
  }

  console.warn("[PUBLIC-SERIALIZER] Synthesis correction layer returned no output, falling back to legacy serializer");
  return scanOutputForLeaks(legacySerializePublicDecisionOutput(decisionState));
}

export function serializePublicDecisionOutputStrict(
  decisionState: DecisionState,
  integrity?: { unrecoverableCorruption: boolean; corruptionDetected: boolean; recoverySucceeded: boolean },
  options?: { decisionInevitable?: boolean },
): StrictSerializationResult {
  decisionState = stripSelectionTraceFromPublicOutput(decisionState);

  const resolution = resolveTerminalState(decisionState, integrity);

  if (resolution.blocksOutput) {
    console.warn(`[STRICT-SERIALIZER] Terminal state ${resolution.terminalState} blocks output: ${resolution.reason}`);
    return {
      output: null,
      serializerPassed: false,
      sharpeningFailed: true,
      sharpeningFallbackUsed: false,
      strictSerializerUsed: true,
      correctedFields: null,
      reconciledConfidenceScore: null,
      failureReason: `Terminal state ${resolution.terminalState} blocks output: ${resolution.reason}`,
    };
  }

  if (resolution.outputBehavior === "structured_low_confidence") {
    console.log(`[STRICT-SERIALIZER] Terminal state ${resolution.terminalState}: emitting structured low-confidence output`);
    const lowConfOutput = scanOutputForLeaks(buildLowConfidenceOutput(decisionState));
    return {
      output: lowConfOutput,
      serializerPassed: true,
      sharpeningFailed: false,
      sharpeningFallbackUsed: false,
      strictSerializerUsed: true,
      correctedFields: null,
      reconciledConfidenceScore: confidenceLabelToScore("Low"),
      failureReason: null,
    };
  }

  const correctionResult = applySynthesisCorrectionLayer(decisionState, { decisionInevitable: options?.decisionInevitable });

  if (correctionResult.success && correctionResult.output) {
    console.log(`[STRICT-SERIALIZER] Correction layer succeeded (${correctionResult.corrections.length} corrections)`);
    return {
      output: scanOutputForLeaks(correctionResult.output),
      serializerPassed: true,
      sharpeningFailed: false,
      sharpeningFallbackUsed: false,
      strictSerializerUsed: true,
      correctedFields: correctionResult.correctedFields,
      reconciledConfidenceScore: correctionResult.reconciledConfidenceScore ?? null,
      failureReason: null,
    };
  }

  const failReason = correctionResult.hardFail
    ? correctionResult.hardFailReason || "Sharpening hard-failed"
    : "Correction layer returned no output";
  console.error(`[STRICT-SERIALIZER] FAILED — ${failReason} (no legacy fallback allowed in public completion path)`);

  return {
    output: null,
    serializerPassed: false,
    sharpeningFailed: true,
    sharpeningFallbackUsed: false,
    strictSerializerUsed: true,
    correctedFields: null,
    reconciledConfidenceScore: null,
    failureReason: failReason,
  };
}

function formatV2(decision: string, why: string, risk: string, reversal: string, action: string, confidence: string, baselineContrastLine?: string | null): string {
  const dec = decision.replace(/\.?\s*$/, "");
  const w = why.replace(/\.?\s*$/, "").replace(/^[A-Z]/, c => c.toLowerCase());
  const r = risk.replace(/\.?\s*$/, "");
  const rev = reversal.replace(/\.?\s*$/, "").replace(/^[A-Z]/, c => c.toLowerCase());
  const act = action.replace(/\.?\s*$/, "");
  const lines: string[] = [];
  if (baselineContrastLine && baselineContrastLine.trim()) {
    lines.push(baselineContrastLine.trim(), "");
  }
  lines.push(
    `${dec}, because ${w}.`,
    "",
    `${r}.`,
    "",
    `This changes if ${rev}.`,
    "",
    `${act}.`,
    "",
    `Confidence: ${confidence}`,
  );
  return lines.join("\n");
}

function buildLowConfidenceOutput(decisionState: DecisionState): string {
  const composed = composePublicDecision(decisionState);
  if (!composed) {
    return buildFailsafeOutput(decisionState);
  }

  return formatV2(composed.decision, composed.why, composed.primaryRisk, composed.reversalCondition, composed.nextAction, "Low", decisionState.baselineContrastLine);
}

function buildConflictNoticeOutput(decisionState: DecisionState, _resolution: TerminalStateResolution): string {
  const constraints = decisionState.activeConstraints.slice(0, 3).join(", ") || "competing factors";
  return formatV2(
    `This question involves conflicting constraints (${constraints}) that prevent a single clear recommendation`,
    `multiple constraints (${constraints}) pull in different directions with no single dominant factor identified`,
    "Choosing without resolving the underlying constraint conflict leads to a suboptimal outcome",
    "one constraint clearly dominates the others",
    "Clarify which constraint matters most to you, then resubmit",
    "Low",
    decisionState.baselineContrastLine
  );
}

function legacySerializePublicDecisionOutput(
  decisionState: DecisionState
): string {
  const composed = composePublicDecision(decisionState);

  if (!composed) {
    return buildFailsafeOutput(decisionState);
  }

  return formatV2(composed.decision, composed.why, composed.primaryRisk, composed.reversalCondition, composed.nextAction, composed.confidence, decisionState.baselineContrastLine);
}

function buildFailsafeOutput(_decisionState: DecisionState): string {
  return formatV2(
    "Analysis could not produce a structured decision for this input",
    "key fields could not be extracted from the input",
    "Incomplete analysis prevents a reliable recommendation",
    "resubmitting with more specific input resolves the extraction failure",
    "Resubmit your question with more specific details today",
    "Low"
  );
}

const HARD_BLOCK_VALIDATORS = new Set([
  "noPrivateLeakage",
  "serializerBoundary",
  "requiredFieldsHard",
  "outputAuthority",
  "primaryRiskAlignment",
  "confidenceUnified",
]);

export function buildValidatorFailsafeOutput(
  decisionState: DecisionState,
  validationResults: { allPassed: boolean; results: Record<string, { valid: boolean; errors: string[]; warnings: string[] }> },
  options?: { decisionInevitable?: boolean },
): string {
  const failedValidators = Object.entries(validationResults.results)
    .filter(([, v]) => !v.valid)
    .map(([k]) => k);

  const hardBlockFailures = failedValidators.filter(v => HARD_BLOCK_VALIDATORS.has(v));
  const hasHardBlockFailure = hardBlockFailures.length > 0;

  if (hasHardBlockFailure) {
    const errorDetails = hardBlockFailures
      .flatMap(v => (validationResults.results[v]?.errors || []).slice(0, 2))
      .join("; ");
    console.error(`[VALIDATOR-FAILSAFE] Hard block on validators: ${hardBlockFailures.join(", ")} — ${errorDetails}`);
  }

  return serializePublicDecisionOutput(decisionState, undefined, options);
}

export function stripSelectionTraceFromPublicOutput(decisionState: DecisionState): DecisionState {
  if (!decisionState.constraintSelection?.selectionTrace) return decisionState;
  const { selectionTrace: _trace, ...restSelection } = decisionState.constraintSelection;
  return {
    ...decisionState,
    constraintSelection: restSelection as typeof decisionState.constraintSelection,
  };
}

export function serializeAdminSession(
  decisionState: DecisionState,
  privateSynthesizedOutput: string
): Record<string, unknown> {
  return {
    publicOutput: serializePublicDecisionOutput(decisionState),
    fullSynthesizedOutput: privateSynthesizedOutput,
    decisionState,
    overrideHistory: decisionState.overrideAuditTrail,
    metadata: decisionState.metadata,
    authority: decisionState.authority,
    stability: decisionState.stability,
    pressure: decisionState.pressure,
    execution: decisionState.execution,
    monitoring: decisionState.monitoring,
  };
}

export function serializeAuditArtifact(
  decisionState: DecisionState,
  privateSynthesizedOutput: string,
  validatorResults: Record<string, unknown>,
  phaseExecutionSummary: Array<{ phaseId: string; status: string }>
): Record<string, unknown> {
  return {
    version: "1.0",
    timestamp: new Date().toISOString(),
    sessionId: decisionState.sessionId,
    publicOutput: serializePublicDecisionOutput(decisionState),
    fullSynthesizedOutput: privateSynthesizedOutput,
    decisionState,
    overrideAuditTrail: decisionState.overrideAuditTrail,
    validatorResults,
    phaseExecutionSummary,
    metadata: {
      ...decisionState.metadata,
      exportType: "audit",
    },
  };
}
