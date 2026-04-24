// terminal-writer-uniqueness-allow-file: Task #1058 — efdl-stress-test is a
// dev-only stress harness that probes the executor with synthetic loads. The
// session-status writes below are inside a stress scenario, not on a real
// user-session V2 path. Not invoked in production runtime; safe to keep as
// legacy until a V2-aware stress harness is built.
import { storage } from "../../storage";
import { executePhase } from "./executors/phase-executor";
import { runEmergenceDetection } from "./emergence-detector";
import type { EmergentFunction, EmergentStressRun } from "@shared/schema";
import type { ProtocolDefinition, PhaseDefinition } from "./types";

export interface BranchDefinition {
  id: string;
  name: string;
  lens: string;
}

export interface StressTestConfig {
  limits: typeof DEFAULT_LIMITS;
  selectedBranches?: string[] | null;
}

export interface BranchResult {
  branchId: string;
  name: string;
  sessionId: number;
  status: "completed" | "partial" | "error";
  phasesRun: string[];
  durationMs: number;
  lensedInput: string;
  terminatedEarly: boolean;
}

export const BRANCH_DEFINITIONS = [
  { id: "BRANCH_01", name: "Grief Interpretation",          lens: "grief" },
  { id: "BRANCH_02", name: "Erotic Devotional Interpretation", lens: "erotic devotional" },
  { id: "BRANCH_03", name: "Memorial Tribute Interpretation", lens: "memorial tribute" },
  { id: "BRANCH_04", name: "Mythic Rebirth Interpretation",  lens: "mythic rebirth" },
  { id: "BRANCH_05", name: "Ritual Object Interpretation",   lens: "ritual object" },
  { id: "BRANCH_06", name: "Commercial Product Interpretation", lens: "commercial product" },
  { id: "BRANCH_07", name: "Platform-Risk Interpretation",   lens: "platform risk" },
  { id: "BRANCH_08", name: "Mass-Market Discoverability Interpretation", lens: "mass-market discoverability" },
];

export const DEFAULT_LIMITS = {
  maxRuntimeSeconds: 90,
  maxPhaseCycles: 2,
  maxRecursionDepth: 4,
  maxInterpretationBranches: 8,
  maxEfPerRun: 20,
};

export const stressRunStore = new Map<string, { startMs: number; aborted: boolean }>();

export async function runBranch(branchDef: BranchDefinition, input: string, protocolId: number, protocol: ProtocolDefinition, limits: typeof DEFAULT_LIMITS, runId: string): Promise<BranchResult> {
  const startMs = Date.now();
  
  // 1. Create session record
  const session = await storage.createSession({
    protocolId,
    provider: "openai",
    inviteCodeId: null,
  });

  const lensedInput = `[${branchDef.lens.toUpperCase()} LENS] ${input}`;
  const phases = ["phase_1", "phase_2", "phase_3"];
  const phasesRun = [];
  let terminatedEarly = false;
  let status: "completed" | "partial" | "error" = "completed";

  try {
    for (const phaseId of phases) {
      // Check elapsed time
      const elapsed = (Date.now() - (stressRunStore.get(runId)?.startMs || Date.now())) / 1000;
      if (elapsed > limits.maxRuntimeSeconds) {
        terminatedEarly = true;
        status = "partial";
        break;
      }

      const phaseDef = protocol.definition.phases.find((p: any) => p.id === phaseId);
      if (!phaseDef) throw new Error(`Phase ${phaseId} not found`);

      await executePhase({
        sessionId: session.id,
        phaseDefinition: phaseDef,
        phaseIndex: protocol.definition.phases.indexOf(phaseDef),
        provider: "openai",
        userInput: lensedInput,
        priorOutputs: {},
      });
      phasesRun.push(phaseId);
    }

    if (!terminatedEarly) {
      // terminal-write-allow: stress-test harness — runs against synthetic
      // sessions outside the V2 publish path; not a production writer.
      await storage.updateSessionStatus(session.id, "completed", protocol.definition.phases.length);
    } else {
      // terminal-write-allow: stress-test harness — synthetic-session writer.
      await storage.updateSessionStatus(session.id, "failed", phasesRun.length);
    }
  } catch (err) {
    console.error(`Error in branch ${branchDef.id}:`, err);
    status = "error";
    // terminal-write-allow: stress-test harness — synthetic-session writer.
    await storage.updateSessionStatus(session.id, "failed", phasesRun.length);
  }

  return {
    branchId: branchDef.id,
    name: branchDef.name,
    sessionId: session.id,
    status,
    phasesRun,
    durationMs: Date.now() - startMs,
    lensedInput,
    terminatedEarly
  };
}

export async function generateDiagnosticReport(stressRun: EmergentStressRun | null, allBranchResults: BranchResult[], efIdsFound: string[]) {
  const allEFs = await storage.getEmergentFunctions();
  const foundEFs = allEFs.filter(ef => efIdsFound.includes(ef.efId));
  const seeds = await storage.getSeededEFs();

  // Section 1: Master Log
  const masterLog = foundEFs.map(ef => ({
    efId: ef.efId,
    detectionClass: ef.detectionClass,
    registryBucket: ef.registryBucket,
    behaviorSummary: ef.behaviorSummary,
    ecs: ef.emergenceConfidenceScore,
    recurrenceCount: ef.recurrenceCount,
    riskClassification: ef.riskClassification,
    seedMatch: ef.seedMatch
  }));

  // Section 2: Confidence Table
  const confidenceTable = foundEFs.map(ef => ({
    efId: ef.efId,
    total: ef.emergenceConfidenceScore,
    ...(ef.confidenceBreakdown as Record<string, number> ?? {})
  }));

  // Section 3: Graph Summary
  const graphNodes = allEFs.length;
  let graphEdges = 0;
  let maxConnections = 0;
  let mostConnectedEf = null;
  const isolatedNodes = [];

  for (const ef of allEFs) {
    const connections = ef.parentNodes.length + ef.childNodes.length;
    graphEdges += connections;
    if (connections > maxConnections) {
      maxConnections = connections;
      mostConnectedEf = ef.efId;
    }
    if (connections === 0) isolatedNodes.push(ef.efId);
  }

  const graphSummary = {
    nodes: graphNodes,
    edges: graphEdges / 2, // Edges are counted twice
    mostConnectedEf,
    isolatedCount: isolatedNodes.length
  };

  // Section 4: Candidate Registry
  const candidateRegistry = allEFs
    .filter(ef => ["Candidate", "Stabilized", "Approved"].includes(ef.approvalStatus))
    .map(ef => ({
      efId: ef.efId,
      candidateModuleName: ef.candidateModuleName,
      ecs: ef.emergenceConfidenceScore,
      modulesInvolved: ef.modulesInvolved,
      recurrenceCount: ef.recurrenceCount,
      status: ef.approvalStatus
    }));

  // Section 5: Containment Warnings
  const containmentWarnings = allEFs
    .filter(ef => ef.approvalStatus === "Contained")
    .map(ef => ({
      efId: ef.efId,
      triggerReason: ef.behaviorSummary,
      riskClassification: ef.riskClassification
    }));

  // Section 6: Approval Queue
  const approvalQueue = allEFs
    .filter(ef => ef.emergenceConfidenceScore >= 60 && ef.recurrenceCount >= 3 && ef.approvalStatus !== "Contained")
    .map(ef => ({
      efId: ef.efId,
      suggestedNextStatus: ef.approvalStatus === "Observed" ? "Candidate" : "Stabilized",
      ecs: ef.emergenceConfidenceScore,
      recurrenceCount: ef.recurrenceCount
    }));

  // Section 7: Seed Match Report
  const seedMatchReport = seeds.map(seed => {
    const matchedEf = foundEFs.find(ef => ef.seedMatch === seed.efId);
    const overlap = matchedEf ? matchedEf.modulesInvolved.filter(m => seed.modulesInvolved.includes(m)).length : 0;
    return {
      seedId: seed.efId,
      seedName: seed.behaviorSummary,
      modules: seed.modulesInvolved,
      matchedEfId: matchedEf ? matchedEf.efId : null,
      moduleOverlap: overlap
    };
  });

  // Section 8: Dashboard Health Summary
  const stats = await storage.getEmergentFunctionStats();
  // Simplified HC checks for the report
  const pipelineStatus = stats.seedHits > 0 ? "OPERATIONAL" : "DEGRADED";
  const checks = [
    { id: "HC1", description: "Seeded events detected", status: stats.seedHits > 0 ? "ok" : "warning", detail: `${stats.seedHits} seeds matched` },
    // others would be computed similarly
  ];

  const dashboardHealth = {
    pipelineStatus,
    checks,
    seedHits: stats.seedHits,
    seedCoverage: Math.round((stats.seedHits / seeds.length) * 100)
  };

  // Section 9: Failure Map
  const failureMap = {
    branchFailures: allBranchResults
      .filter(r => r.status === "error" || r.status === "partial")
      .map(r => ({
        branchId: r.branchId,
        name: r.name,
        error: r.status === "error" ? "Execution failed" : "Timed out",
        durationMs: r.durationMs,
        phasesRun: r.phasesRun
      })),
    terminationReason: stressRun?.terminationReason ?? null
  };

  // Section 10: Emergence Map
  const emergenceMap = allBranchResults.map(br => {
    const efsInBranch = foundEFs.filter(ef => ef.seenInSessionIds.includes(br.sessionId));
    return {
      branchId: br.branchId,
      name: br.name,
      efs: efsInBranch.map(ef => ({
        efId: ef.efId,
        type: ef.firstSeenSessionId === br.sessionId ? "First" : "Also"
      }))
    };
  });

  return {
    masterLog,
    confidenceTable,
    graphSummary,
    candidateRegistry,
    containmentWarnings,
    approvalQueue,
    seedMatchReport,
    dashboardHealth,
    failureMap,
    emergenceMap
  };
}

export async function runStressTest(runId: string, input: string, config: StressTestConfig) {
  const run = await storage.getStressRun(runId);
  if (!run) return;

  const protocol = await storage.getProtocol(1); // Default protocol
  if (!protocol) return;

  await storage.updateStressRun(runId, { status: "running", startedAt: new Date() });
  stressRunStore.set(runId, { startMs: Date.now(), aborted: false });

  const branchesToRun = BRANCH_DEFINITIONS
    .slice(0, config.limits.maxInterpretationBranches)
    .filter(b => !config.selectedBranches || config.selectedBranches.includes(b.id));

  const allBranchResults = [];
  const efIdsFound = new Set<string>();
  let terminationReason = null;
  let currentEfCount = 0;

  for (let i = 0; i < branchesToRun.length; i++) {
    const branch = branchesToRun[i];
    const runState = stressRunStore.get(runId);
    
    if (runState?.aborted) {
      terminationReason = "manual_stop";
      break;
    }

    const elapsed = (Date.now() - runState!.startMs) / 1000;
    if (elapsed > config.limits.maxRuntimeSeconds) {
      terminationReason = "max_runtime";
      break;
    }

    if (currentEfCount >= config.limits.maxEfPerRun) {
      terminationReason = "max_ef_per_run";
      break;
    }

    const branchResult = await runBranch(branch, input, protocol.id, { ...protocol, description: protocol.description ?? undefined, definition: protocol.definition as { phases: PhaseDefinition[] } }, config.limits, runId);
    allBranchResults.push(branchResult);

    // Run emergence detection
    await runEmergenceDetection(branchResult.sessionId);

    // Check for new EFs
    const updatedEFs = await storage.getEmergentFunctions();
    const newEFs = updatedEFs.filter(ef => ef.seenInSessionIds.includes(branchResult.sessionId));
    newEFs.forEach(ef => efIdsFound.add(ef.efId));
    currentEfCount = efIdsFound.size;

    await storage.updateStressRun(runId, {
      currentBranchIndex: i + 1,
      branchResults: allBranchResults,
      efCount: currentEfCount,
      efIdsFound: Array.from(efIdsFound),
      branchSessionIds: allBranchResults.map(r => r.sessionId)
    });

    if (branchResult.terminatedEarly) {
      terminationReason = "max_runtime";
      break;
    }
  }

  const finalRun = await storage.getStressRun(runId) ?? null;
  const report = await generateDiagnosticReport(finalRun, allBranchResults, Array.from(efIdsFound));

  await storage.updateStressRun(runId, {
    status: terminationReason ? "terminated" : "completed",
    completedAt: new Date(),
    terminationReason,
    diagnosticReport: report
  });

  await storage.createAuditLog({
    sessionId: null,
    phaseExecutionId: null,
    action: "stress_test_completed",
    prompt: null,
    output: null,
    details: { runId, efCount: currentEfCount, branchesRun: allBranchResults.length, terminationReason }
  });

  stressRunStore.delete(runId);
}
