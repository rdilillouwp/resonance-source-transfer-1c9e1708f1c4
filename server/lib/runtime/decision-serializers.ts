import type { DecisionState } from "./decision-state";
import { validatePublicSerializerBoundary } from "./decision-validators";
import { applySynthesisCorrectionLayer, buildCorrectionLayerErrorOutput } from "./synthesis-correction-layer";

export interface PublicDecisionOutput {
  decision: string;
  primaryRisk: string;
  why: string;
  whatCouldMakeThisWrong: string;
  nextStep: string;
  confidence?: string;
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

  const output: PublicDecisionOutput = {
    decision: sanitizeForPublic(decisionState.finalDecision),
    primaryRisk: sanitizeForPublic(decisionState.primaryRisk || "Risk assessment pending"),
    why: sanitizeForPublic(why),
    whatCouldMakeThisWrong: sanitizeForPublic(whatCouldMakeThisWrong),
    nextStep: sanitizeForPublic(nextStep),
  };

  if (confidence) {
    output.confidence = confidence;
  }

  if (decisionState.monitoring.liveSignals.length > 0) {
    output.monitoringSignal = decisionState.monitoring.liveSignals[0];
  }

  return output;
}

function buildWhySection(state: DecisionState): string {
  const parts: string[] = [];

  if (state.dominantConstraint) {
    parts.push(state.dominantConstraint);
  }

  const criticalAssumptions = state.assumptionStatus.assumptions
    .filter(a => a.critical && a.status === "holding")
    .map(a => a.text);
  if (criticalAssumptions.length > 0) {
    parts.push(criticalAssumptions[0]);
  }

  if (state.rejectedAlternative) {
    parts.push(`The alternative (${state.rejectedAlternative}) was rejected because it fails under the governing constraint.`);
  }

  if (parts.length === 0) {
    if (state.activeConstraints.length > 0) {
      parts.push(`Driven by: ${state.activeConstraints.slice(0, 2).join(", ")}`);
    } else {
      parts.push("Based on the analysis of constraints, risks, and execution feasibility.");
    }
  }

  return parts.join(" ");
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

  if (parts.length === 0) {
    if (state.pressure.breakpoint) {
      parts.push(state.pressure.breakpoint);
    } else {
      parts.push("No specific reversal condition identified — monitor for changes in core assumptions.");
    }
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
  return "Proceed with the decision and monitor key assumptions.";
}

function buildConfidenceLabel(state: DecisionState): string | null {
  const score = state.stability.confidenceScore;
  if (score === null) return null;
  if (score >= 80) return "High";
  if (score >= 50) return "Medium";
  return "Low";
}

export function serializePublicDecisionOutput(
  decisionState: DecisionState
): string {
  const correctionResult = applySynthesisCorrectionLayer(decisionState);

  if (correctionResult.success && correctionResult.output) {
    console.log(`[PUBLIC-SERIALIZER] Synthesis correction layer applied successfully (${correctionResult.corrections.length} corrections)`);
    return correctionResult.output;
  }

  if (correctionResult.hardFail) {
    console.error("[PUBLIC-SERIALIZER] Synthesis correction layer hard-failed:", correctionResult.hardFailReason);
    return buildCorrectionLayerErrorOutput(correctionResult.hardFailReason || "Unknown correction failure");
  }

  console.warn("[PUBLIC-SERIALIZER] Synthesis correction layer returned no output, falling back to legacy serializer");
  return legacySerializePublicDecisionOutput(decisionState);
}

function legacySerializePublicDecisionOutput(
  decisionState: DecisionState
): string {
  const composed = composePublicDecision(decisionState);

  if (!composed) {
    return buildFailsafeOutput(decisionState);
  }

  const lines: string[] = [];

  lines.push("DECISION:");
  lines.push(composed.decision);
  lines.push("");

  lines.push("PRIMARY RISK:");
  lines.push(composed.primaryRisk);
  lines.push("");

  lines.push("WHY:");
  lines.push(composed.why);
  lines.push("");

  lines.push("WHAT WOULD MAKE THIS WRONG:");
  lines.push(composed.whatCouldMakeThisWrong);
  lines.push("");

  lines.push("DO THIS NEXT:");
  lines.push(composed.nextStep);

  if (composed.confidence) {
    lines.push("");
    lines.push("CONFIDENCE:");
    lines.push(composed.confidence);
  }

  return lines.join("\n");
}

function buildFailsafeOutput(decisionState: DecisionState): string {
  const missingFields: string[] = [];
  if (!decisionState.finalDecision) missingFields.push("finalDecision");
  if (!decisionState.primaryRisk) missingFields.push("primaryRisk");

  return [
    "DECISION:",
    "Analysis could not produce a structured decision for this input.",
    "",
    "PRIMARY RISK:",
    "Incomplete analysis — key fields could not be extracted.",
    "",
    "WHY:",
    `Missing governing fields: ${missingFields.join(", ")}. The analysis was run but could not be structured into a decision format.`,
    "",
    "DO THIS NEXT:",
    "Try submitting your question again. This issue is typically transient.",
  ].join("\n");
}

export function buildValidatorFailsafeOutput(
  decisionState: DecisionState,
  validationResults: { allPassed: boolean; results: Record<string, { valid: boolean; errors: string[]; warnings: string[] }> }
): string {
  const failedValidators = Object.entries(validationResults.results)
    .filter(([, v]) => !v.valid)
    .map(([k]) => k);

  const hasLeakage = failedValidators.includes("noPrivateLeakage") || failedValidators.includes("serializerBoundary");
  
  if (hasLeakage) {
    return [
      "DECISION:",
      decisionState.finalDecision ? sanitizeForPublic(decisionState.finalDecision) : "Decision could not be verified for public delivery.",
      "",
      "PRIMARY RISK:",
      "Decision output requires additional review before full delivery.",
      "",
      "WHY:",
      "The analysis completed but output verification flagged content that needs review.",
      "",
      "DO THIS NEXT:",
      "Contact support or rerun the analysis if the output appears incomplete.",
    ].join("\n");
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
