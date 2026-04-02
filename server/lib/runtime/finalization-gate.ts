import { storage } from "../../storage";

export type OutputStatus = "certified" | "degraded" | "failed" | "hardlocked";
export type FinalStatus =
  | "certified"
  | "degraded"
  | "failed"
  | "hardlocked";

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
    degradedSubsystems: string[];
    evidenceAlignmentPassed: boolean | null;
  };
}

export async function computeFinalizationGate(sessionId: number): Promise<FinalizationResult> {
  const session = await storage.getSession(sessionId);
  if (!session) {
    return {
      finalStatus: "failed",
      outputStatus: "failed",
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
        degradedSubsystems: [],
        evidenceAlignmentPassed: null,
      },
    };
  }

  if (session.status === "hardlocked" || session.status === "hardlocked_reviewable") {
    return {
      finalStatus: "hardlocked",
      outputStatus: "hardlocked",
      failureReason: `Session hardlocked: ${session.standardError || "integrity violation"}`,
      details: {
        completedPhases: 0,
        requiredPhases: 0,
        hasPublicDecisionOutput: false,
        hasSynthesizedOutput: false,
        hasStandardOutput: false,
        validationPassed: null,
        timedOutPhases: [],
        stuckRunningPhases: [],
        degradedSubsystems: [],
        evidenceAlignmentPassed: null,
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

  const degradedSubs = ai.degradedSubsystems as Record<string, unknown> | undefined;
  const degradedSubsystems: string[] = degradedSubs ? Object.keys(degradedSubs).filter(k => {
    const sub = degradedSubs[k] as { degraded?: boolean } | undefined;
    return sub?.degraded === true;
  }) : [];

  const evidenceAlignment = ai.evidenceAlignmentResult as { verdict?: string; passed?: boolean } | undefined;
  const evidenceAlignmentPassed = evidenceAlignment
    ? (evidenceAlignment.verdict === "pass" || evidenceAlignment.passed === true)
    : null;

  const isDecisionSession = ai.isDecisionSession === true;
  const hasFullDeliverableOutput = isDecisionSession ? hasPublicDecisionOutput : (hasSynthesizedOutput || hasStandardOutput);
  const hasFallbackOutput = hasSynthesizedOutput || hasStandardOutput;

  let outputStatus: OutputStatus;
  let finalStatus: FinalStatus;
  let failureReason: string | null = null;

  if (session.status === "failed") {
    outputStatus = "failed";
    finalStatus = "failed";
    failureReason = session.standardError || `Session failed. ${completedPhases}/${requiredPhases} phases completed.`;
  } else if (timedOutPhases.length > 0 && !hasFullDeliverableOutput && !hasFallbackOutput) {
    outputStatus = "failed";
    finalStatus = "failed";
    failureReason = `${timedOutPhases.length} phase(s) timed out: ${timedOutPhases.join(", ")}. No output was produced.`;
  } else if (stuckRunningPhases.length > 0 && !hasFullDeliverableOutput && !hasFallbackOutput) {
    outputStatus = "failed";
    finalStatus = "failed";
    failureReason = `${stuckRunningPhases.length} phase(s) still stuck in running state: ${stuckRunningPhases.join(", ")}`;
  } else if (hasFullDeliverableOutput && validationPassed === false) {
    outputStatus = "degraded";
    finalStatus = "degraded";
    failureReason = "Output was generated but failed validation checks";
  } else if (hasFullDeliverableOutput) {
    const isDegraded = degradedSubsystems.length > 0 ||
      evidenceAlignmentPassed === false ||
      (completedPhases < requiredPhases && requiredPhases > 0);

    if (isDegraded) {
      outputStatus = "degraded";
      finalStatus = "degraded";
      const reasons: string[] = [];
      if (completedPhases < requiredPhases && requiredPhases > 0) {
        reasons.push(`Only ${completedPhases}/${requiredPhases} phases completed`);
      }
      if (degradedSubsystems.length > 0) {
        reasons.push(`Degraded subsystems: ${degradedSubsystems.join(", ")}`);
      }
      if (evidenceAlignmentPassed === false) {
        reasons.push("Evidence alignment check failed");
      }
      failureReason = reasons.join("; ");
    } else {
      outputStatus = "certified";
      finalStatus = "certified";
    }
  } else if (hasSynthesizedOutput && completedPhases > 0) {
    outputStatus = "degraded";
    finalStatus = "degraded";
    failureReason = `Synthesized output available but public decision output missing. ${completedPhases}/${requiredPhases} phases completed.`;
  } else if (hasStandardOutput && completedPhases > 0) {
    outputStatus = "degraded";
    finalStatus = "degraded";
    failureReason = `Standard output available but protocol output missing. ${completedPhases}/${requiredPhases} phases completed.`;
  } else {
    outputStatus = "failed";
    finalStatus = "failed";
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
    degradedSubsystems,
    evidenceAlignmentPassed,
  };

  console.log(`[FINALIZATION-GATE] Session ${sessionId}: finalStatus=${finalStatus}, outputStatus=${outputStatus}, ` +
    `completed=${completedPhases}/${requiredPhases}, hasPublicDecision=${hasPublicDecisionOutput}, ` +
    `hasSynthesized=${hasSynthesizedOutput}, hasStandard=${hasStandardOutput}, ` +
    `validation=${validationPassed}, timedOut=[${timedOutPhases.join(",")}], ` +
    `stuck=[${stuckRunningPhases.join(",")}], degraded=[${degradedSubsystems.join(",")}], ` +
    `evidenceAlignment=${evidenceAlignmentPassed}, reason=${failureReason || "none"}`);

  return { finalStatus, outputStatus, failureReason, details };
}

export async function applyFinalizationGate(sessionId: number): Promise<FinalizationResult> {
  const session = await storage.getSession(sessionId);
  const existingOutputStatus = session?.outputStatus;
  const existingFinalStatus = session?.finalStatus;

  const result = await computeFinalizationGate(sessionId);

  const SEVERITY_ORDER: Record<string, number> = {
    "certified": 0,
    "degraded": 1,
    "hardlocked": 2,
    "failed": 3,
  };

  const existingSeverity = SEVERITY_ORDER[existingOutputStatus || ""] ?? -1;
  const newSeverity = SEVERITY_ORDER[result.outputStatus] ?? -1;

  const hasSynthNow = result.details.hasSynthesizedOutput || result.details.hasPublicDecisionOutput || result.details.hasStandardOutput;
  const existingFailureReason = session?.failureReason || "";
  const wasFailedWithNoOutput = existingOutputStatus === "failed" && existingFinalStatus === "failed" && existingFailureReason.includes("No deliverable output produced");
  const shouldAllowUpgrade = wasFailedWithNoOutput && hasSynthNow && newSeverity < existingSeverity;

  if (existingSeverity > newSeverity && existingOutputStatus && !shouldAllowUpgrade) {
    console.log(`[FINALIZATION-GATE] Session ${sessionId}: Preserving stricter prior status ${existingOutputStatus}/${existingFinalStatus} (severity ${existingSeverity}) over computed ${result.outputStatus}/${result.finalStatus} (severity ${newSeverity})`);
    result.outputStatus = existingOutputStatus as OutputStatus;
    result.finalStatus = (existingFinalStatus || result.finalStatus) as FinalStatus;
  } else if (shouldAllowUpgrade) {
    console.log(`[FINALIZATION-GATE] Session ${sessionId}: Upgrading status from ${existingOutputStatus}/${existingFinalStatus} to ${result.outputStatus}/${result.finalStatus} — synthesis output now available`);
  }

  await storage.updateSessionFinalizationStatus(sessionId, result.finalStatus, result.outputStatus, result.failureReason);

  if (shouldAllowUpgrade && result.outputStatus === "certified" && session?.status === "completed_with_errors") {
    await storage.updateSessionStatus(sessionId, "completed", session.currentPhaseIndex ?? 0);
    console.log(`[FINALIZATION-GATE] Session ${sessionId}: Session status upgraded from completed_with_errors to completed (output is ${result.outputStatus})`);
  }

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
