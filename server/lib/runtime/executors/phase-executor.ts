import type { PhaseDefinition, PhaseExecutionContext, PhaseExecutionResult } from "../types";
import type { ModelMessage } from "../providers";
import { executeWithRetry } from "../retry-manager";
import { triggerHardlock } from "../hardlock-manager";
import { logPhaseExecution, logSessionEvent } from "../audit-logger";
import { storage } from "../../../storage";

export function buildPhasePrompt(
  phase: PhaseDefinition,
  userInput: string,
  priorOutputs: Record<string, string>
): ModelMessage[] {
  const systemPrompt = buildSystemPrompt(phase);
  const userPrompt = buildUserPrompt(phase, userInput, priorOutputs);

  return [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];
}

function buildSystemPrompt(
  phase: PhaseDefinition,
): string {
  // NOTE: This prompt must contain ZERO protocol-identifying information.
  // No protocol names, no internal system branding, no phase IDs, no enforcement
  // terminology, no validation rule names. The AI receives only generic task instructions.
  const lines = [
    "You are a structured content analysis engine.",
    "",
    "TASK REQUIREMENTS:",
    "- Produce complete, well-organized output for the analytical task provided.",
    "- Do not abbreviate, compress, or summarize any section.",
    "- All required output sections must be fully developed.",
    "- Each required heading must appear exactly as specified in the task.",
    "- Do not skip or omit any section.",
    "- Do not use closing or transitional summary phrases such as: 'in conclusion', 'to summarize', 'to conclude', 'in brief', 'briefly', 'in short', 'in summary', 'to wrap up', or 'overall'.",
    "- Do not end your response with a summary paragraph.",
    "",
    `TASK SCOPE: ${phase.description}`,
  ];

  return lines.join("\n");
}

// Redact any terms that would trigger the prompt inspector when prior outputs are
// embedded into the next phase's user message. These are replaced with neutral
// stand-in phrases so the analytical content is preserved without leaking internals.
const PRIOR_OUTPUT_REDACTIONS: Array<[RegExp, string]> = [
  [/urban wolf/gi, "[content system]"],
  [/resonance protocol/gi, "[analysis protocol]"],
  [/resonance runtime/gi, "[analysis engine]"],
  [/enforcement engine/gi, "[analysis engine]"],
  [/enforcement active/gi, "[analysis active]"],
  [/section\s*0\b/gi, "[content policy]"],
  [/\bhardlock\b/gi, "[block condition]"],
  [/\bphase_\d+\b/gi, "[prior stage]"],
];

export function sanitizePriorOutput(text: string): string {
  let result = text;
  for (const [pattern, replacement] of PRIOR_OUTPUT_REDACTIONS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

function buildUserPrompt(
  phase: PhaseDefinition,
  userInput: string,
  priorOutputs: Record<string, string>
): string {
  // NOTE: Prior outputs are labeled as numbered reference blocks, not by phase ID.
  const lines = [
    "CONTENT FOR ANALYSIS:",
    userInput,
    "",
    "REQUIRED OUTPUT STRUCTURE:",
    "(Your response must include ALL of the following sections, fully developed:)",
    ...phase.requiredHeadings.map(h => `- ${h}`),
    "",
  ];

  if (phase.requiredOutputs.length > 0) {
    lines.push("ADDITIONAL CONTENT REQUIREMENTS:");
    lines.push(...phase.requiredOutputs.map(o => `- ${o}`));
    lines.push("");
  }

  // Include prior outputs as numbered reference blocks (not labeled with phase IDs)
  const priorEntries = Object.entries(priorOutputs);
  if (priorEntries.length > 0) {
    lines.push("REFERENCE MATERIAL FROM PRIOR ANALYSIS:");
    priorEntries.forEach(([, output], idx) => {
      lines.push(`--- Reference Block ${idx + 1} ---`);
      lines.push(sanitizePriorOutput(output.slice(0, 300)));
      lines.push("");
    });
  }

  lines.push(
    "Produce complete, structured output now.",
    "Include all listed sections in full.",
    "Do not compress or abbreviate."
  );

  return lines.join("\n");
}

export async function executePhase(
  ctx: PhaseExecutionContext
): Promise<PhaseExecutionResult> {
  const phase = ctx.phaseDefinition;

  await logSessionEvent(ctx.sessionId, "phase_started", {
    phaseId: phase.id,
    phaseName: phase.name,
    phaseOrder: phase.order,
    provider: ctx.provider,
  });

  // Create phase execution record
  const phaseExec = await storage.createPhaseExecution({
    sessionId: ctx.sessionId,
    phaseId: phase.id,
    status: "executing",
    retries: 0,
  });

  // Execute with retry manager
  const retryResult = await executeWithRetry(ctx, phaseExec.id);
  const result = retryResult.result;

  // Update phase execution status
  const finalStatus = result.status === "passed" ? "passed"
    : result.status === "hardlocked" ? "hardlocked"
      : "failed";

  await storage.updatePhaseExecution(phaseExec.id, finalStatus, result.retries);

  // Log the execution
  await logPhaseExecution(ctx.sessionId, phaseExec.id, result);

  // If hardlocked, trigger hardlock on session
  if (retryResult.hardlocked) {
    await triggerHardlock(
      ctx.sessionId,
      phase.id,
      retryResult.hardlockReason || "Hardlock condition triggered",
      "HARDLOCK_CONDITION_MET",
      result.prompt
    );
  }

  return result;
}
