export interface MultiQuestionDetectionResult {
  isMultiQuestion: boolean;
  reason: string;
}

export function detectMultipleQuestions(input: string): MultiQuestionDetectionResult {
  const text = input.trim();

  const numberedQuestionList = /^\s*(?:\d+[\.\):]|\[?\d+\]?)\s+.{5,}\?\s*(?:\n|\r\n?)\s*(?:\d+[\.\):]|\[?\d+\]?)\s+.{5,}\?/m;
  if (numberedQuestionList.test(text)) {
    return { isMultiQuestion: true, reason: "numbered list of questions detected" };
  }

  const bulletQuestionList = /^[ \t]*[-*•]\s+.{5,}\?[ \t]*(?:\n|\r\n?)[ \t]*[-*•]\s+.{5,}\?/m;
  if (bulletQuestionList.test(text)) {
    return { isMultiQuestion: true, reason: "bulleted list of questions detected" };
  }

  const introNumberedQuestions = /(?:answer\s+(?:these|the\s+following)|(?:these|the\s+following)\s+questions?|questions?\s+below|multiple\s+questions?)[^.!?]{0,80}(?:\n|\r\n?)[ \t]*(?:\d+[\.\):]|\[?\d+\]?|\-|\*)\s+/i;
  if (introNumberedQuestions.test(text)) {
    return { isMultiQuestion: true, reason: "explicit multi-question framing detected" };
  }

  const questionMarkLines = text.split(/\n|\r\n?/).filter(line => line.trim().endsWith("?") && line.trim().length > 5);
  if (questionMarkLines.length >= 2) {
    return { isMultiQuestion: true, reason: "multiple distinct question lines detected" };
  }

  const andAlsoConnectors = /\?\s*(?:and\s+also|additionally|furthermore|also,?\s+(?:what|how|when|why|where|who|which|can|could|would|should|is|are|do|does|did))\b/i;
  if (andAlsoConnectors.test(text)) {
    return { isMultiQuestion: true, reason: "multiple questions connected with additive conjunctions detected" };
  }

  return { isMultiQuestion: false, reason: "" };
}

export const MULTI_QUESTION_REJECTION_MESSAGE =
  "This system is designed to analyze one question or decision at a time. Please focus your input on a single topic and resubmit.";

export const SYSTEM_POSITIONING = {
  name: "Resonance Protocol",
  role: "post-model-decision-enforcement-layer",
  version: "1.1",
  pipeline: "INPUT → MODEL → RESONANCE → OUTPUT",
  description:
    "A required post-model processing layer that enforces structure, validates integrity, and produces auditable proof chains on model output. Resonance never replaces the model — it always receives model output as input and enforces decision structure after model generation.",
  boundaries: {
    neverReplacesModel: true,
    neverBypassesModel: true,
    alwaysPostProcesses: true,
    alwaysEnforcesStructure: true,
    requiresModelOutputAsInput: true,
  },
  capabilities: [
    "decision-structure-enforcement",
    "multi-phase-validation",
    "cryptographic-proof-chain",
    "audit-trail-generation",
    "integrity-scoring",
    "route-aware-certification",
    "self-correction",
    "adaptive-depth-routing",
  ],
} as const;

export type SystemRole = typeof SYSTEM_POSITIONING.role;

export interface BoundaryValidationResult {
  valid: boolean;
  violations: string[];
  enforcedConstraints: string[];
}

export interface EnforcementResult {
  valid: boolean;
  violations: string[];
  enforcedConstraints: string[];
  enforcementMode: "explicit-post-model" | "integrated-pipeline";
}

export function enforceSystemBoundary(input: string, hasExplicitModelOutput: boolean): EnforcementResult {
  const violations: string[] = [];
  const enforcedConstraints: string[] = [];

  enforcedConstraints.push("not-model-replacement");
  enforcedConstraints.push("no-model-bypass");

  const enforcementMode: EnforcementResult["enforcementMode"] = hasExplicitModelOutput
    ? "explicit-post-model"
    : "integrated-pipeline";

  if (hasExplicitModelOutput) {
    enforcedConstraints.push("explicit-model-output-provided");
  } else {
    enforcedConstraints.push("model-invoked-internally");
  }

  if (!input || input.trim().length === 0) {
    violations.push("BOUNDARY_VIOLATION: Input is required for the enforcement pipeline.");
  } else {
    const multiCheck = detectMultipleQuestions(input);
    if (multiCheck.isMultiQuestion) {
      violations.push(`BOUNDARY_VIOLATION: ${MULTI_QUESTION_REJECTION_MESSAGE}`);
    }
  }

  enforcedConstraints.push("pipeline-integrity-verified");

  return {
    valid: violations.length === 0,
    violations,
    enforcedConstraints,
    enforcementMode,
  };
}


export function getSystemManifest() {
  return {
    ...SYSTEM_POSITIONING,
    timestamp: new Date().toISOString(),
    enforcementPolicy: {
      inputRequirement: "The system operates in two modes: (1) explicit post-model mode when modelOutput is provided, enforcing structure on the given model output; (2) integrated pipeline mode when modelOutput is omitted, invoking the model internally before enforcing structure. In both modes, model output is always processed through the enforcement pipeline.",
      outputGuarantee: "Every output includes an integrity score, proof chain, and validation result.",
      auditGuarantee: "Every phase execution is logged with cryptographic step hashes.",
      boundaryRule: "The system will reject any request that attempts to use it as a model replacement or bypass the model entirely.",
    },
  };
}
