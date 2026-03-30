import type { DecisionState } from "./decision-state";
import { DecisionTerminalState, mapConfidenceScore, resolveTerminalState, type TerminalStateResolution } from "./decision-state";
import { validatePublicSerializerBoundary } from "./decision-validators";
import { applySynthesisCorrectionLayer, buildCorrectionLayerErrorOutput } from "./synthesis-correction-layer";

export interface PublicDecisionOutput {
  decision: string;
  primaryRisk: string;
  why: string;
  whatCouldMakeThisWrong: string;
  nextStep: string;
  confidence: string;
  monitoringSignal?: string;
}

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
  const boundaryCheck = validatePublicSerializerBoundary(decisionState);
  if (!boundaryCheck.valid) {
    console.error("[PUBLIC-COMPOSER] Serializer boundary violation:", boundaryCheck.errors);
    return null;
  }

  if (!decisionState.finalDecision) {
    return null;
  }

  const why = buildWhySection(decisionState);
  const whatCouldMakeThisWrong = buildReversalSection(decisionState);
  const nextStep = buildNextStepSection(decisionState);
  const confidence = buildConfidenceLabel(decisionState);

  if (!decisionState.primaryRisk?.trim()) {
    console.error("[PUBLIC-COMPOSER] Missing required field: primaryRisk");
    return null;
  }
  if (!why.trim()) {
    console.error("[PUBLIC-COMPOSER] Missing required field: why (no constraint basis)");
    return null;
  }
  if (!whatCouldMakeThisWrong.trim()) {
    console.error("[PUBLIC-COMPOSER] Missing required field: reversal_condition");
    return null;
  }
  if (!nextStep.trim()) {
    console.error("[PUBLIC-COMPOSER] Missing required field: next_action");
    return null;
  }

  const output: PublicDecisionOutput = {
    decision: sanitizeForPublic(decisionState.finalDecision),
    primaryRisk: sanitizeForPublic(decisionState.primaryRisk),
    why: sanitizeForPublic(why),
    whatCouldMakeThisWrong: sanitizeForPublic(whatCouldMakeThisWrong),
    nextStep: sanitizeForPublic(nextStep),
    confidence,
  };

  if (decisionState.monitoring.liveSignals.length > 0) {
    output.monitoringSignal = decisionState.monitoring.liveSignals[0];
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

export function serializePublicDecisionOutput(
  decisionState: DecisionState,
  integrity?: { unrecoverableCorruption: boolean; corruptionDetected: boolean; recoverySucceeded: boolean },
): string {
  const resolution = resolveTerminalState(decisionState, integrity);

  if (resolution.blocksOutput) {
    console.warn(`[PUBLIC-SERIALIZER] Terminal state ${resolution.terminalState} blocks output (${resolution.outputBehavior}): ${resolution.reason}`);

    switch (resolution.outputBehavior) {
      case "conflict_notice":
        return buildConflictNoticeOutput(decisionState, resolution);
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
    return buildLowConfidenceOutput(decisionState);
  }

  const correctionResult = applySynthesisCorrectionLayer(decisionState);

  if (correctionResult.success && correctionResult.output) {
    console.log(`[PUBLIC-SERIALIZER] Synthesis correction layer applied successfully (${correctionResult.corrections.length} corrections)`);
    return correctionResult.output;
  }

  if (correctionResult.hardFail) {
    const terminalLabel = correctionResult.terminalState
      ? ` [terminal: ${correctionResult.terminalState}]`
      : "";
    console.error(`[PUBLIC-SERIALIZER] Synthesis correction layer hard-failed${terminalLabel}:`, correctionResult.hardFailReason);

    if (correctionResult.terminalState === DecisionTerminalState.SHARPENING_VALIDATION_EXHAUSTED) {
      return JSON.stringify({
        error: true,
        terminalState: DecisionTerminalState.SHARPENING_VALIDATION_EXHAUSTED,
        reason: "Output sharpening could not produce a structurally valid decision within the maximum number of correction attempts.",
        contractSignal: "SHARPENING_VALIDATION_EXHAUSTED",
        output: null,
      });
    }

    return buildCorrectionLayerErrorOutput(correctionResult.hardFailReason || "Unknown correction failure");
  }

  console.warn("[PUBLIC-SERIALIZER] Synthesis correction layer returned no output, falling back to legacy serializer");
  return legacySerializePublicDecisionOutput(decisionState);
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

  return formatV2(composed.decision, composed.why, composed.primaryRisk, composed.whatCouldMakeThisWrong, composed.nextStep, "Low", decisionState.baselineContrastLine);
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

  return formatV2(composed.decision, composed.why, composed.primaryRisk, composed.whatCouldMakeThisWrong, composed.nextStep, composed.confidence, decisionState.baselineContrastLine);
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
  validationResults: { allPassed: boolean; results: Record<string, { valid: boolean; errors: string[]; warnings: string[] }> }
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

    const derivedConfidence = mapConfidenceScore(decisionState.stability.confidenceScore);

    return formatV2(
      decisionState.finalDecision ? sanitizeForPublic(decisionState.finalDecision) : "Decision could not be verified for public delivery",
      "output verification flagged content that needs review",
      "Decision output requires additional review before full delivery",
      "resubmitting with more specific input resolves the verification failure",
      "Resubmit your question with more specific details today",
      derivedConfidence
    );
  }

  return serializePublicDecisionOutput(decisionState);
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
