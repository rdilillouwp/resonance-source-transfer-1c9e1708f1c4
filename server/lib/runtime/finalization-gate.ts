import { storage } from "../../storage";

export type OutputStatus = "delivered" | "withheld" | "missing" | "partial";
export type FinalStatus =
  | "completed_successfully"
  | "completed_partial"
  | "completed_withheld"
  | "partial_failure"
  | "timed_out"
  | "failed";

export interface FinalizationResult {
  finalStatus: FinalStatus;
  outputStatus: OutputStatus;
  failureReason: string | null;
  details: {
    completedPhases: number;
    requiredPhases: number;
    hasPublicDecisionOutput: boolean;
    hasSynthesizedOutput: boolean;
    hasStandardOutput: boolean;
    validationPassed: boolean | null;
    timedOutPhases: string[];
    stuckRunningPhases: string[];
  };
}

export async function computeFinalizationGate(sessionId: number): Promise<FinalizationResult> {
  const session = await storage.getSession(sessionId);
  if (!session) {
    return {
      finalStatus: "failed",
      outputStatus: "missing",
      failureReason: "Session not found",
      details: {
        completedPhases: 0,
        requiredPhases: 0,
        hasPublicDecisionOutput: false,
        hasSynthesizedOutput: false,
        hasStandardOutput: false,
        validationPassed: null,
        timedOutPhases: [],
        stuckRunningPhases: [],
      },
    };
  }

  const phaseExecs = await storage.getPhaseExecutions(sessionId);
  const phaseRoute = session.phaseRoute || [];
  const requiredPhases = phaseRoute.length;

  const passedPhases = phaseExecs.filter(pe => pe.status === "passed");
  const completedPhases = passedPhases.length;
  const timedOutPhases = phaseExecs.filter(pe => pe.status === "timed_out").map(pe => pe.phaseId);
  const stuckRunningPhases = phaseExecs.filter(pe => pe.status === "executing" || pe.status === "retrying" || pe.status === "running").map(pe => pe.phaseId);

  const ai = (session.adaptiveIntelligence as Record<string, unknown>) || {};
  const hasPublicDecisionOutput = !!(
    ai.publicDecisionOutput &&
    typeof ai.publicDecisionOutput === "string" &&
    (ai.publicDecisionOutput as string).length > 30
  );
  const hasSynthesizedOutput = !!(session.synthesizedOutput && session.synthesizedOutput.length > 10);
  const hasStandardOutput = !!(session.standardOutput && session.standardOutput.length > 10);

  const qualityGate = ai.qualityGate as { passed?: boolean } | undefined;
  const validationPassed = qualityGate?.passed ?? null;

  const hasFullDeliverableOutput = hasPublicDecisionOutput;
  const hasFallbackOutput = hasSynthesizedOutput || hasStandardOutput;

  let outputStatus: OutputStatus;
  let finalStatus: FinalStatus;
  let failureReason: string | null = null;

  if (timedOutPhases.length > 0 && !hasFullDeliverableOutput && !hasFallbackOutput) {
    outputStatus = "missing";
    finalStatus = "timed_out";
    failureReason = `${timedOutPhases.length} phase(s) timed out: ${timedOutPhases.join(", ")}. No output was produced.`;
  } else if (stuckRunningPhases.length > 0) {
    outputStatus = "missing";
    finalStatus = "partial_failure";
    failureReason = `${stuckRunningPhases.length} phase(s) still stuck in running state: ${stuckRunningPhases.join(", ")}`;
  } else if (hasFullDeliverableOutput && validationPassed === false) {
    outputStatus = "withheld";
    finalStatus = "completed_withheld";
    failureReason = "Output was generated but failed validation checks";
  } else if (hasFullDeliverableOutput) {
    if (completedPhases < requiredPhases && requiredPhases > 0) {
      outputStatus = "partial";
      finalStatus = "completed_partial";
      failureReason = `Only ${completedPhases}/${requiredPhases} phases completed`;
    } else {
      outputStatus = "delivered";
      finalStatus = "completed_successfully";
    }
  } else if (hasSynthesizedOutput && completedPhases > 0) {
    outputStatus = "partial";
    finalStatus = "completed_partial";
    failureReason = `Synthesized output available but public decision output missing. ${completedPhases}/${requiredPhases} phases completed.`;
  } else if (hasStandardOutput && completedPhases > 0) {
    outputStatus = "partial";
    finalStatus = "completed_partial";
    failureReason = `Standard output available but protocol output missing. ${completedPhases}/${requiredPhases} phases completed.`;
  } else {
    outputStatus = "missing";
    finalStatus = "partial_failure";
    failureReason = `No deliverable output produced. ${completedPhases}/${requiredPhases} phases completed.`;
  }

  const details = {
    completedPhases,
    requiredPhases,
    hasPublicDecisionOutput,
    hasSynthesizedOutput,
    hasStandardOutput,
    validationPassed,
    timedOutPhases,
    stuckRunningPhases,
  };

  console.log(`[FINALIZATION-GATE] Session ${sessionId}: finalStatus=${finalStatus}, outputStatus=${outputStatus}, ` +
    `completed=${completedPhases}/${requiredPhases}, hasPublicDecision=${hasPublicDecisionOutput}, ` +
    `hasSynthesized=${hasSynthesizedOutput}, hasStandard=${hasStandardOutput}, ` +
    `validation=${validationPassed}, timedOut=[${timedOutPhases.join(",")}], ` +
    `stuck=[${stuckRunningPhases.join(",")}], reason=${failureReason || "none"}`);

  return { finalStatus, outputStatus, failureReason, details };
}

export async function applyFinalizationGate(sessionId: number): Promise<FinalizationResult> {
  const result = await computeFinalizationGate(sessionId);

  await storage.updateSessionFinalizationStatus(sessionId, result.finalStatus, result.outputStatus, result.failureReason);

  await storage.createAuditLog({
    sessionId,
    action: "finalization_gate_applied",
    details: {
      finalStatus: result.finalStatus,
      outputStatus: result.outputStatus,
      failureReason: result.failureReason,
      ...result.details,
    },
  });

  return result;
}
