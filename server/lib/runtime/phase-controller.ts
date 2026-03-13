import { storage } from "../../storage";
import { executePhase } from "./executors/phase-executor";
import type { ProtocolDefinition, PhaseExecutionContext, PhaseExecutionResult, PhaseCompletionSignal, PhaseCompletionStatus } from "./types";
import { PACKAGING_PHASE_IDS } from "./types";
import { logSessionEvent, logRuntimeSpine } from "./audit-logger";
import { extractSpineFromOutput, formatSpineForContext } from "./spine-generator";
import { incrementActiveSessions, decrementActiveSessions } from "./session-tracker";

let strictProtocolMode = true;

export function getStrictProtocolMode(): boolean {
  return strictProtocolMode;
}

export function setStrictProtocolMode(enabled: boolean): void {
  strictProtocolMode = enabled;
}

export interface PhaseControllerResult {
  success: boolean;
  result?: PhaseExecutionResult;
  hardlocked: boolean;
  hardlockReason?: string;
  sessionComplete: boolean;
  nextPhaseIndex: number;
  message: string;
  completionSignal?: PhaseCompletionSignal;
  dependencyViolation?: boolean;
}

export async function advanceSession(
  sessionId: number,
  protocol: ProtocolDefinition,
  userInput: string,
  provider: string,
  userApiKey?: string,
  inputContentType?: "interpretive" | "factual",
  imageData?: string
): Promise<PhaseControllerResult> {
  incrementActiveSessions();
  try {
    return await advanceSessionInner(sessionId, protocol, userInput, provider, userApiKey, inputContentType, imageData);
  } finally {
    decrementActiveSessions();
  }
}

async function advanceSessionInner(
  sessionId: number,
  protocol: ProtocolDefinition,
  userInput: string,
  provider: string,
  userApiKey?: string,
  inputContentType?: "interpretive" | "factual",
  imageData?: string
): Promise<PhaseControllerResult> {
  const session = await storage.getSession(sessionId);
  if (!session) {
    throw new Error(`Session ${sessionId} not found`);
  }

  if (session.status === "hardlocked") {
    return {
      success: false,
      hardlocked: true,
      hardlockReason: "Session is hardlocked. No further execution permitted.",
      sessionComplete: false,
      nextPhaseIndex: session.currentPhaseIndex,
      message: "Session hardlocked. Cannot execute.",
    };
  }

  if (session.status === "completed") {
    return {
      success: false,
      hardlocked: false,
      sessionComplete: true,
      nextPhaseIndex: session.currentPhaseIndex,
      message: "Session already completed.",
    };
  }

  // Filter phases to only those in the session's route (null = run all)
  const allPhases = protocol.definition.phases;
  const sessionPhaseRoute = session.phaseRoute as string[] | null;
  const phases = sessionPhaseRoute
    ? allPhases.filter((p: any) => sessionPhaseRoute.includes(p.id))
    : allPhases;

  const currentPhaseIndex = session.currentPhaseIndex;

  if (currentPhaseIndex >= phases.length) {
    await storage.updateSessionStatus(sessionId, "completed", currentPhaseIndex);
    return {
      success: true,
      hardlocked: false,
      sessionComplete: true,
      nextPhaseIndex: currentPhaseIndex,
      message: "All phases completed. Session complete.",
    };
  }

  const currentPhase = phases[currentPhaseIndex];
  const isPackagingPhase = PACKAGING_PHASE_IDS.includes(currentPhase.id);
  const pipeline: "core" | "packaging" = isPackagingPhase ? "packaging" : "core";
  const startTs = Date.now();

  const priorLogs = await storage.getAuditLogs(sessionId);
  const passedPhaseIds = new Set(
    priorLogs
      .filter(l => l.action === "phase_passed")
      .map(l => (l.details as any)?.phaseId)
      .filter(Boolean)
  );

  if (strictProtocolMode) {
    for (let i = 0; i < currentPhaseIndex; i++) {
      const priorPhase = phases[i];
      if (!passedPhaseIds.has(priorPhase.id)) {
        const signal: PhaseCompletionSignal = {
          phase: currentPhaseIndex + 1,
          phaseId: currentPhase.id,
          phaseName: currentPhase.name,
          pipeline,
          status: "BLOCKED",
          started: startTs,
          finished: Date.now(),
          inputSize: userInput.length,
          outputSize: 0,
          dependenciesVerified: false,
          blockReason: `Prerequisite ${priorPhase.id} (${priorPhase.name}) has not passed`,
        };
        await logPhaseCompletionSignal(sessionId, signal);
        return {
          success: false,
          hardlocked: false,
          sessionComplete: false,
          nextPhaseIndex: currentPhaseIndex,
          message: `BLOCKED: Phase ${currentPhaseIndex + 1} cannot execute — prerequisite ${priorPhase.id} not satisfied.`,
          completionSignal: signal,
          dependencyViolation: true,
        };
      }
    }
  }

  const priorOutputs = await gatherPriorSpines(sessionId, phases, currentPhaseIndex);

  const ctx: PhaseExecutionContext = {
    sessionId,
    phaseDefinition: currentPhase,
    phaseIndex: currentPhaseIndex,
    provider,
    userInput,
    priorOutputs,
    userApiKey,
    inputContentType,
    imageData,
  };

  const result = await executePhase(ctx);

  // After a phase passes, generate and persist its runtime spine for use by downstream phases
  if (result.status === "passed" && result.output) {
    const priorPhaseIds = phases.slice(0, currentPhaseIndex).map((p: any) => p.id);
    const validatorFailures = result.validatorResults?.corrections ?? [];
    const spine = extractSpineFromOutput(
      currentPhase.id,
      currentPhase.name,
      result.output,
      validatorFailures,
      priorPhaseIds
    );
    logRuntimeSpine(sessionId, currentPhase.id, spine as unknown as Record<string, unknown>).catch(() => {});
  }

  const finishTs = Date.now();
  const isHardlocked = result.status === "hardlocked";
  const nextPhaseIndex = result.status === "passed" ? currentPhaseIndex + 1 : currentPhaseIndex;
  const isComplete = result.status === "passed" && nextPhaseIndex >= phases.length;

  const newStatus = isHardlocked ? "hardlocked"
    : isComplete ? "completed"
      : "in_progress";

  await storage.updateSessionStatus(sessionId, newStatus, nextPhaseIndex);

  const completionStatus: PhaseCompletionStatus =
    result.status === "passed" ? "PASS"
    : result.status === "hardlocked" ? "FAILED"
    : "FAILED";

  const signal: PhaseCompletionSignal = {
    phase: currentPhaseIndex + 1,
    phaseId: currentPhase.id,
    phaseName: currentPhase.name,
    pipeline,
    status: completionStatus,
    started: startTs,
    finished: finishTs,
    inputSize: userInput.length,
    outputSize: result.output?.length ?? 0,
    dependenciesVerified: true,
    failureReason: result.status !== "passed" ? (result.hardlockReason || "Phase execution failed") : undefined,
  };
  await logPhaseCompletionSignal(sessionId, signal);

  return {
    success: result.status === "passed",
    result,
    hardlocked: isHardlocked,
    hardlockReason: result.hardlockReason,
    sessionComplete: isComplete,
    nextPhaseIndex,
    message: isHardlocked
      ? `HARDLOCK: ${result.hardlockReason}`
      : result.status === "passed"
        ? `Phase ${currentPhaseIndex + 1} (${currentPhase.name}) passed validation.`
        : `Phase ${currentPhaseIndex + 1} failed validation.`,
    completionSignal: signal,
    dependencyViolation: false,
  };
}

async function logPhaseCompletionSignal(sessionId: number, signal: PhaseCompletionSignal): Promise<void> {
  await storage.createAuditLog({
    sessionId,
    action: "phase_completion_signal",
    details: signal as unknown as Record<string, unknown>,
  });
}

async function gatherPriorSpines(
  sessionId: number,
  phases: any[],
  currentPhaseIndex: number
): Promise<Record<string, string>> {
  const priorContext: Record<string, string> = {};

  if (currentPhaseIndex === 0) return priorContext;

  const logs = await storage.getAuditLogs(sessionId);

  for (let i = 0; i < currentPhaseIndex; i++) {
    const phase = phases[i];

    const detailsHasPhaseId = (d: unknown, id: string): boolean => {
      if (d && typeof d === "object" && "phaseId" in (d as Record<string, unknown>)) {
        return (d as Record<string, unknown>).phaseId === id;
      }
      return false;
    };

    // Try to find a saved runtime spine for this phase
    const spineLog = logs.find(
      l => l.action === "runtime_spine" && detailsHasPhaseId(l.details, phase.id)
    );

    if (spineLog?.details) {
      const spineDetails = spineLog.details as Record<string, unknown>;
      const spine = spineDetails.spine;
      priorContext[phase.id] = formatSpineForContext(spine, i);
      continue;
    }

    // Fallback: no spine saved yet — generate one on-the-fly from canonical output
    const canonicalLog = logs.find(
      l => l.action === "phase_passed" && detailsHasPhaseId(l.details, phase.id)
    );

    if (canonicalLog?.output) {
      const spine = extractSpineFromOutput(phase.id, phase.name, canonicalLog.output, [], []);
      priorContext[phase.id] = formatSpineForContext(spine, i);
    }
  }

  return priorContext;
}
