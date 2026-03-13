import { storage } from "../../storage";
import { executePhase } from "./executors/phase-executor";
import type { ProtocolDefinition, PhaseExecutionContext, PhaseExecutionResult, PhaseCompletionSignal, PhaseCompletionStatus, AnalysisTypeSelection } from "./types";
import { PACKAGING_PHASE_IDS } from "./types";
import { logSessionEvent, logRuntimeSpine } from "./audit-logger";
import { extractSpineFromOutput, formatSpineForContext, type RuntimeSpine } from "./spine-generator";
import { incrementActiveSessions, decrementActiveSessions } from "./session-tracker";
import { runObservationAdapter } from "./observation-schema-adapter";
import { runMultiPerspectiveAnalysis } from "./perspective-engine";
import type { ProviderName } from "./providers";
import { classifySessionLayers } from "./runtime-layer-classifier";
import { preRunPatternMatching } from "./resonance-pattern-registry";

export type PerspectiveStatus = "not_started" | "running" | "completed" | "error";
const perspectiveStatusMap = new Map<number, PerspectiveStatus>();

export function getPerspectiveAnalysisStatus(sessionId: number): PerspectiveStatus {
  return perspectiveStatusMap.get(sessionId) ?? "not_started";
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
  adapterNote?: string;
}

export async function advanceSession(
  sessionId: number,
  protocol: ProtocolDefinition,
  userInput: string,
  provider: string,
  userApiKey?: string,
  inputContentType?: "interpretive" | "factual",
  imageData?: string,
  analysisType?: AnalysisTypeSelection
): Promise<PhaseControllerResult> {
  incrementActiveSessions();
  try {
    return await advanceSessionInner(sessionId, protocol, userInput, provider, userApiKey, inputContentType, imageData, analysisType);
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
  imageData?: string,
  analysisType?: AnalysisTypeSelection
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

  const priorOutputs = await gatherPriorSpines(sessionId, phases, currentPhaseIndex);

  let resonanceAugmentation: string | null = null;
  if (currentPhase.id === "phase_15") {
    try {
      const augmentation = await preRunPatternMatching(sessionId);
      if (augmentation && augmentation.matchedPatterns.length > 0) {
        const augLines: string[] = [
          "HISTORICAL PATTERN INTELLIGENCE (from Resonance Pattern Registry):",
          `Matched ${augmentation.matchedPatterns.length} historical pattern(s) from ${augmentation.totalPatternsChecked} total.`,
          "",
        ];
        for (const match of augmentation.matchedPatterns) {
          augLines.push(
            `- Pattern #${match.patternId} (confidence: ${(match.confidence * 100).toFixed(1)}%, ${match.occurrenceCount} prior runs, similarity: ${(match.similarity * 100).toFixed(0)}%):`
          );
          for (const adj of match.predictionAdjustments) {
            augLines.push(`  → ${adj.direction} predicted ${adj.metric}: ${adj.reason}`);
          }
        }
        augLines.push("");
        augLines.push("Note: These predictions augment but do not override symbolic reasoning.");
        resonanceAugmentation = augLines.join("\n");

        await logSessionEvent(sessionId, "resonance_pattern_augmentation", {
          phaseId: "phase_15",
          matchedPatterns: augmentation.matchedPatterns.length,
          predictionSummary: augmentation.predictionSummary,
          totalPatternsChecked: augmentation.totalPatternsChecked,
          matchTimestamp: augmentation.matchTimestamp,
          augmentationBlock: augmentation,
        });
      }
    } catch (err) {
      console.error("[RPR] Pre-run pattern matching error:", err);
    }
  }

  let processedInput = userInput;
  let adapterTranslated = false;
  const adapterResult = await runObservationAdapter(sessionId, currentPhase.id, userInput);

  if (adapterResult.rejected) {
    const rejSignal: PhaseCompletionSignal = {
      phase: currentPhaseIndex + 1,
      phaseId: currentPhase.id,
      phaseName: currentPhase.name,
      pipeline,
      status: "FAILED",
      started: startTs,
      finished: Date.now(),
      inputSize: userInput.length,
      outputSize: 0,
      dependenciesVerified: true,
      failureReason: adapterResult.rejectionReason || "Attempt to rewrite Phase I required headings rejected.",
      adapterNote: adapterResult.rejectionReason,
    };
    await logPhaseCompletionSignal(sessionId, rejSignal);
    return {
      success: false,
      hardlocked: false,
      sessionComplete: false,
      nextPhaseIndex: currentPhaseIndex,
      message: adapterResult.rejectionReason || "Adapter rejected input: attempt to rewrite Phase I required headings.",
      completionSignal: rejSignal,
      dependencyViolation: false,
      adapterNote: adapterResult.rejectionReason,
    };
  }

  processedInput = adapterResult.processedInput;
  adapterTranslated = adapterResult.wasTranslated;

  const augmentedPriorOutputs = resonanceAugmentation
    ? `${priorOutputs}\n\n---\n${resonanceAugmentation}\n---`
    : priorOutputs;

  const ctx: PhaseExecutionContext = {
    sessionId,
    phaseDefinition: currentPhase,
    phaseIndex: currentPhaseIndex,
    provider,
    userInput: processedInput,
    priorOutputs: augmentedPriorOutputs,
    userApiKey,
    inputContentType,
    imageData,
    analysisType,
  };

  if (currentPhase.id === "phase_15b") {
    const phaseExec = await storage.createPhaseExecution({
      sessionId,
      phaseId: "phase_15b",
      status: "running",
      retries: 0,
      externalConstraintRetries: 0,
    });
    const { executePhase15B } = await import("./executors/phase-15b-executor");
    const symbolExtractions = await storage.getSymbolExtractionsBySession(sessionId);
    const symbols = symbolExtractions.flatMap(se => se.symbols).slice(0, 20);
    const auditLogs = await storage.getAuditLogs(sessionId);
    const phase3Log = auditLogs.find(l => l.action === "phase_passed" && (l.details as any)?.phaseId === "phase_3");
    const toneCodes: string[] = [];
    if (phase3Log?.output) {
      for (const kw of ["ironic", "defiant", "nostalgic", "reverent", "satirical", "sincere", "melancholic", "triumphant", "rebellious", "contemplative", "provocative", "tender"]) {
        if (phase3Log.output.toLowerCase().includes(kw)) toneCodes.push(kw);
      }
    }
    const phase6Log = auditLogs.find(l => l.action === "phase_passed" && (l.details as any)?.phaseId === "phase_6");
    const archetypes: string[] = [];
    if (phase6Log?.output) {
      for (const kw of ["Witness", "Vessel", "Architect", "Warrior", "Sage", "Rebel", "Shadow", "Creator", "Explorer", "Hero"]) {
        if (phase6Log.output.includes(kw)) archetypes.push(kw);
      }
    }
    try {
      const phase15bResult = await executePhase15B({ sessionId, symbolStack: symbols, toneCodes, archetypes });
      const output = `Phase XV-B Behavioral Resonance Synthesis\n\nCombined Score: ${phase15bResult.combinedScore}/10\nSymbolic Strength: ${phase15bResult.symbolicStrength}/10\nEmotional Alignment: ${phase15bResult.emotionalAlignment}/10\nIdentity Resonance: ${phase15bResult.identityResonance}/10\nBehavioral Confirmation: ${phase15bResult.behavioralConfirmation}/10\n\nResearch Citations: ${phase15bResult.researchCitations.length} papers referenced\nDimensions backed by research: ${Object.entries(phase15bResult.researchBackedDimensions).filter(([,v]) => v.length > 0).length}/4`;
      await storage.updatePhaseExecution(phaseExec.id, "passed", 0);
      await storage.updateSessionStatus(sessionId, session.status, currentPhaseIndex + 1);
      await logSessionEvent(sessionId, "phase_passed", {
        phaseId: "phase_15b",
        phaseName: currentPhase.name,
        pipeline: "core",
      });
      const signal: PhaseCompletionSignal = {
        phase: currentPhaseIndex + 1,
        phaseId: "phase_15b",
        phaseName: currentPhase.name,
        pipeline: "core",
        status: "PASS",
        started: startTs,
        finished: Date.now(),
        inputSize: 0,
        outputSize: output.length,
        dependenciesVerified: true,
      };
      await logPhaseCompletionSignal(sessionId, signal);
      return {
        success: true,
        hardlocked: false,
        sessionComplete: false,
        nextPhaseIndex: currentPhaseIndex + 1,
        message: `Phase XV-B completed. Combined resonance: ${phase15bResult.combinedScore}/10`,
        completionSignal: signal,
      };
    } catch (err: any) {
      await storage.updatePhaseExecution(phaseExec.id, "failed", 0);
      await logSessionEvent(sessionId, "phase_15b_controller_error", { error: err?.message || String(err) });
      const failSignal: PhaseCompletionSignal = {
        phase: currentPhaseIndex + 1,
        phaseId: "phase_15b",
        phaseName: currentPhase.name,
        pipeline: "core",
        status: "FAILED",
        started: startTs,
        finished: Date.now(),
        inputSize: 0,
        outputSize: 0,
        dependenciesVerified: true,
        failureReason: err?.message || String(err),
      };
      await logPhaseCompletionSignal(sessionId, failSignal);
      return {
        success: false,
        hardlocked: false,
        sessionComplete: false,
        nextPhaseIndex: currentPhaseIndex,
        message: `Phase XV-B failed: ${err?.message || String(err)}`,
        completionSignal: failSignal,
      };
    }
  }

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
    inputSize: processedInput.length,
    outputSize: result.output?.length ?? 0,
    dependenciesVerified: true,
    failureReason: result.status !== "passed" ? (result.hardlockReason || "Phase execution failed") : undefined,
    adapterNote: adapterTranslated ? "External observation schema detected and translated to Phase I structure." : undefined,
  };
  await logPhaseCompletionSignal(sessionId, signal);

  if (isComplete && userInput) {
    const validProviders: ProviderName[] = ["openai", "anthropic", "gemini"];
    const resolvedProvider: ProviderName = validProviders.includes(provider as ProviderName)
      ? (provider as ProviderName)
      : "openai";
    perspectiveStatusMap.set(sessionId, "running");
    runMultiPerspectiveAnalysis(sessionId, userInput, resolvedProvider, userApiKey)
      .then(async (paResult) => {
        await logSessionEvent(sessionId, "perspective_analysis_metadata", {
          perspectivesUsed: paResult.diagnostics.perspectivesUsed,
          stopReason: paResult.diagnostics.stopReason,
          flags: paResult.diagnostics.flags,
          executionTimeMs: paResult.diagnostics.executionTimeMs,
          perspectiveNames: paResult.perspectives.map(p => p.perspectiveName),
        });
        await logSessionEvent(sessionId, "perspective_analysis_results", {
          perspectives: paResult.perspectives.map(p => ({
            perspectiveId: p.perspectiveId,
            perspectiveName: p.perspectiveName,
            analysis: p.analysis,
            noveltyScore: p.noveltyScore,
          })),
          scopeGovernor: paResult.scopeGovernor,
          diagnostics: {
            perspectivesUsed: paResult.diagnostics.perspectivesUsed,
            stopReason: paResult.diagnostics.stopReason,
            flags: paResult.diagnostics.flags,
            capReachedMessage: paResult.diagnostics.capReachedMessage,
          },
        });
        perspectiveStatusMap.set(sessionId, "completed");
      })
      .catch(async (err: unknown) => {
        const errMsg = err instanceof Error ? err.message : String(err);
        await logSessionEvent(sessionId, "perspective_analysis_error", { error: errMsg }).catch(() => {});
        perspectiveStatusMap.set(sessionId, "error");
      });
  }

  classifySessionLayers(sessionId).then(async (layerSummary) => {
    try {
      await storage.updateSessionRuntimeLayers(sessionId, layerSummary);
    } catch {}
  }).catch(() => {});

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
    adapterNote: adapterTranslated ? "External observation schema detected and translated to Phase I structure." : undefined,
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
      priorContext[phase.id] = formatSpineForContext(spine as RuntimeSpine, i);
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
