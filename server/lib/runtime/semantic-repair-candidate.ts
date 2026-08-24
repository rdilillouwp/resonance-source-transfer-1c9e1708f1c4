import { buildPhasePrompt } from "./executors/phase-executor";
import { containsInvalidPhaseArtifactText } from "./phase-artifact-validity";
import { callModel, type ProviderName } from "./providers";
import type { PhaseExecutionContext } from "./types";
import { validatePhaseOutput, type ValidationResult } from "./validators";

export interface SemanticRepairCandidate {
  output: string;
  provider: string;
  model: string;
  validation: ValidationResult;
  artifactTextValid: boolean;
}

/**
 * Generates a correction candidate without invoking an executor or retry
 * manager. It deliberately has no storage, audit, disposition, or adaptive
 * intelligence dependency: callers must explicitly verify and commit a
 * candidate before it can replace a completed phase result.
 */
export async function generateSemanticRepairCandidate(input: {
  phaseContext: PhaseExecutionContext;
  originalOutput: string;
  semanticFinding: string;
}): Promise<SemanticRepairCandidate> {
  const { phaseContext, originalOutput, semanticFinding } = input;
  // Candidate generation must retain the canonical route lock used by the
  // original phase. A legacy routeProfile is only a fallback when no effective
  // route family was resolved.
  const authoritativeRouteProfile =
    phaseContext.effectiveRouteFamily ?? phaseContext.routeProfile;
  const messages = buildPhasePrompt(
    phaseContext.phaseDefinition,
    phaseContext.userInput,
    phaseContext.priorOutputs,
    phaseContext.imageData,
    phaseContext.analysisType,
    authoritativeRouteProfile,
    phaseContext.hardeningContextBlock,
    undefined,
    phaseContext.effectiveRouteFamily ?? null,
  );
  const systemMessage = messages[0];
  if (typeof systemMessage?.content === "string") {
    systemMessage.content = `${systemMessage.content}

TARGETED SEMANTIC CORRECTION:
Return a complete replacement for the phase artifact. Preserve the phase's
required structure and all valid reasoning. Correct only the identified
semantic issue; do not mention this correction instruction or verifier.

IDENTIFIED ISSUE:
${semanticFinding}

ORIGINAL PHASE ARTIFACT:
${originalOutput}`;
  }

  const result = await callModel({
    provider: phaseContext.provider as ProviderName,
    model: phaseContext.model,
    role: "semantic_repair_candidate",
    messages,
    userApiKey: phaseContext.userApiKey,
    maxTokens: 4_000,
    signal: phaseContext.signal,
    noCoalesce: true,
  });
  const output = result.output;
  const validation = validatePhaseOutput(
    output,
    phaseContext.phaseDefinition,
    phaseContext.inputContentType ?? "factual",
    phaseContext.analysisType,
    { shielded: phaseContext.shielded === true, userInput: phaseContext.userInput },
  );
  return {
    output,
    provider: result.provider ?? phaseContext.provider,
    model: result.model,
    validation,
    artifactTextValid: output.length >= 100 && !containsInvalidPhaseArtifactText(output),
  };
}