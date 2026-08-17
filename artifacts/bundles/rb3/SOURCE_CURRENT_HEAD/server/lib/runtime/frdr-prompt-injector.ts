import type { AmbiguityDetectionResult } from "./ambiguity-detector";

export const FRDR_REQUIRED_HEADINGS = [
  "DECLARED REASONING FRAME",
  "FRAME JUSTIFICATION",
  "RESOLUTION WITHIN FRAME",
  "INTERNAL CONSISTENCY VALIDATION",
] as const;

export const FRDR_OPTIONAL_HEADING = "ALTERNATIVE FRAME CROSS-CHECK";

export function buildFrdrSystemConstraint(
  detection: AmbiguityDetectionResult
): string {
  const typeCounts: Record<string, number> = {};
  for (const s of detection.signals) {
    typeCounts[s.type] = (typeCounts[s.type] || 0) + 1;
  }
  const signalSummary = Object.entries(typeCounts)
    .map(([type, count]) => `${type} (${count})`)
    .join(", ");

  return [
    "",
    "FRAME RESOLUTION & DECLARATION RULE (FRDR)  -  ACTIVE:",
    `Ambiguity signals detected in user input: ${signalSummary}.`,
    "Before resolving the content, you MUST explicitly declare and justify a reasoning framework.",
    "Your output MUST include ALL of the following sections in this order:",
    "",
    "1. DECLARED REASONING FRAME",
    "   State the logical or interpretive framework you are adopting to resolve this input.",
    "   Name the frame explicitly (e.g., classical logic, paraconsistent logic, pragmatic interpretation, meta-linguistic analysis).",
    "",
    "2. FRAME JUSTIFICATION",
    "   Explain WHY this framework is appropriate for the input. Reference the specific ambiguity,",
    "   paradox, or contradiction present and why your chosen frame handles it.",
    "",
    "3. RESOLUTION WITHIN FRAME",
    "   Resolve the input using your declared framework. Show your reasoning step by step.",
    "   Do not evade, dismiss, or label the input as 'unanswerable' without first attempting resolution.",
    "",
    "4. INTERNAL CONSISTENCY VALIDATION",
    "   Verify that your resolution is internally consistent within your declared frame.",
    "   Identify any remaining tensions and explain how they are handled.",
    "",
    "5. ALTERNATIVE FRAME CROSS-CHECK (optional)",
    "   If applicable, briefly describe at least one alternative reasoning framework that could apply.",
    "   Explain how the resolution would differ under that alternative frame.",
    "",
    "Sections 1–4 are required and must each appear as a distinct headed section. Section 5 is optional but encouraged.",
  ].join("\n");
}

export function buildFrdrUserConstraint(
  detection: AmbiguityDetectionResult
): string {
  const types = detection.signalTypes.join(", ");

  return [
    "",
    `NOTE: This input contains ${types} signals.`,
    "You must follow the FRDR protocol: declare your reasoning frame before resolving.",
    "Include the four required FRDR sections (Declared Reasoning Frame, Frame Justification, Resolution Within Frame, Internal Consistency Validation) in your response. Optionally include Alternative Frame Cross-Check.",
  ].join("\n");
}
