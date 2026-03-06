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
  const systemPrompt = buildSystemPrompt(phase, priorOutputs);
  const userPrompt = buildUserPrompt(phase, userInput, priorOutputs);

  return [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];
}

function buildSystemPrompt(
  phase: PhaseDefinition,
  priorOutputs: Record<string, string>
): string {
  const lines = [
    "=== URBAN WOLF / RESONANCE PROTOCOL RUNTIME ENGINE ===",
    "SECTION 0 ENFORCEMENT ACTIVE",
    "STRUCTURAL DEVIATION TOLERANCE: ZERO",
    "",
    `CURRENT PHASE: Phase ${phase.order} - ${phase.name}`,
    `PHASE ID: ${phase.id}`,
    "",
    "SECTION 0 RULES (MANDATORY - NO EXCEPTIONS):",
    "1. You MUST NOT summarize, compress, or abbreviate any section",
    "2. You MUST NOT skip any required output sections",
    "3. You MUST produce ALL required headings in EXACTLY the specified format",
    "4. You MUST NOT use forbidden phrases or patterns",
    "5. You MUST NOT interpret beyond the scope of this phase",
    "6. Structural deviation tolerance is ZERO",
    "",
    `PHASE DESCRIPTION: ${phase.description}`,
    "",
    "REQUIRED OUTPUT HEADINGS (MUST ALL BE PRESENT):",
    ...phase.requiredHeadings.map(h => `- ${h}`),
    "",
    "REQUIRED OUTPUT SECTIONS:",
    ...phase.requiredOutputs.map(o => `- ${o}`),
    "",
    "FORBIDDEN PATTERNS (DO NOT USE):",
    ...phase.forbiddenPatterns.map(p => `- "${p}"`),
    "",
  ];

  if (Object.keys(priorOutputs).length > 0) {
    lines.push("PRIOR PHASE OUTPUTS AVAILABLE:");
    for (const [phaseId, output] of Object.entries(priorOutputs)) {
      const phaseNum = phaseId.replace("phase_", "");
      lines.push(`Phase ${phaseNum} Output (truncated to 500 chars): ${output.slice(0, 500)}...`);
    }
    lines.push("");
  }

  lines.push(
    "BEGIN PHASE EXECUTION NOW. Produce COMPLETE, UNCOMPRESSED output. DO NOT SUMMARIZE."
  );

  return lines.join("\n");
}

function buildUserPrompt(
  phase: PhaseDefinition,
  userInput: string,
  priorOutputs: Record<string, string>
): string {
  const lines = [
    `Execute Phase ${phase.order}: ${phase.name}`,
    "",
    "SUBJECT INPUT:",
    userInput,
    "",
  ];

  // Include specific prior phases referenced in required inputs
  for (const required of phase.requiredInputs) {
    if (required.startsWith("phase_") && priorOutputs[required]) {
      lines.push(`=== ${required.toUpperCase()} OUTPUT (REFERENCE) ===`);
      lines.push(priorOutputs[required]);
      lines.push("");
    }
  }

  lines.push(
    "Produce complete, structured output for this phase now.",
    "Include ALL required headings. DO NOT compress or summarize.",
    "Section 0 is active. Zero deviation tolerance enforced."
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
