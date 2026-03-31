import { callModel } from "../runtime/providers";
import { storage } from "../../storage";
import type { ProtocolDefinition } from "../runtime/types";

export interface BenchmarkRunResult {
  singlePassOutput: string;
  singlePassFailed: boolean;
  singlePassError?: string;
  pipelineOutput: string;
  pipelineFailed: boolean;
  pipelineError?: string;
}

export async function runSinglePass(input: string): Promise<string> {
  const result = await callModel({
    provider: "openai",
    model: "gpt-4.1",
    messages: [
      {
        role: "system",
        content: "You are a helpful, thorough analytical assistant. Provide a comprehensive, well-structured response to the user's input. Be specific, cite reasoning, and address multiple dimensions of the problem.",
      },
      { role: "user", content: input },
    ],
    maxTokens: 4000,
    skipInspection: true,
  });
  return result.output;
}

export async function runPipelineForBenchmark(input: string): Promise<{ output: string; failed: boolean; error?: string }> {
  const { readFileSync } = await import("fs");
  const { join } = await import("path");

  let phasesData: { phases: unknown[] };
  let metadata: Record<string, unknown>;
  try {
    const phasesPath = join(process.cwd(), "protocol/generated/protocol.phases.json");
    const metadataPath = join(process.cwd(), "protocol/generated/protocol.metadata.json");
    phasesData = JSON.parse(readFileSync(phasesPath, "utf-8"));
    metadata = JSON.parse(readFileSync(metadataPath, "utf-8"));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { output: "", failed: true, error: `Protocol file read error: ${msg}` };
  }

  const protocolRows = await storage.getProtocols();
  let protocolRow = protocolRows[0];
  if (!protocolRow) {
    protocolRow = await storage.createProtocol({
      name: (metadata.name as string) || "RESONANCE Protocol",
      version: (metadata.version as string) || "1.1",
      description: (metadata.description as string) || "Multi-phase reasoning protocol",
      definition: { metadata, phases: phasesData.phases },
    });
  }

  const session = await storage.createSession({
    protocolId: protocolRow.id,
    provider: "openai",
    executionMode: "benchmark",
  });

  const { advanceSession } = await import("../runtime/phase-controller");

  const protocolDef: ProtocolDefinition = {
    id: protocolRow.id,
    name: protocolRow.name,
    version: protocolRow.version,
    definition: { phases: phasesData.phases as ProtocolDefinition["definition"]["phases"] },
  };

  const routePhases = (await storage.getSession(session.id))?.phaseRoute as string[] | null;
  const phaseCount = Array.isArray(phasesData.phases) ? phasesData.phases.length : 0;
  const maxPhases = routePhases?.length || phaseCount || 50;
  let completedCount = 0;
  let failedCount = 0;
  let lastError: string | undefined;
  let lastSuccessfulOutput = "";

  for (let i = 0; i < maxPhases; i++) {
    const currentSession = await storage.getSession(session.id);
    if (!currentSession || currentSession.status === "hardlocked" || currentSession.status === "completed" || currentSession.status === "finalizing" || currentSession.status === "failed") {
      break;
    }

    try {
      const result = await advanceSession(session.id, protocolDef, input, "openai", undefined, "factual");
      if (result.success && result.result?.output) {
        lastSuccessfulOutput = result.result.output;
        completedCount++;
      } else if (!result.success && !result.sessionComplete && !result.hardlocked) {
        failedCount++;
      }
      if (result.sessionComplete || result.hardlocked) break;
    } catch (err: unknown) {
      failedCount++;
      lastError = err instanceof Error ? err.message : String(err);
      console.error(`[BENCHMARK] Phase ${i} error for session ${session.id}:`, err);
      break;
    }
  }

  let finalSession = await storage.getSession(session.id);

  if (finalSession?.status === "finalizing") {
    for (let wait = 0; wait < 60; wait++) {
      await new Promise(r => setTimeout(r, 2000));
      finalSession = await storage.getSession(session.id);
      if (finalSession?.status !== "finalizing") break;
    }
  }

  const isTerminal = finalSession && (finalSession.status === "completed" || finalSession.status === "hardlocked" || finalSession.status === "failed");

  if (!isTerminal && completedCount > 0) {
    await storage.updateSessionStatus(session.id, "completed", completedCount);
  }

  const refreshedSession = isTerminal ? finalSession : await storage.getSession(session.id);
  const dbOutput = refreshedSession?.standardOutput || "";
  const output = dbOutput || lastSuccessfulOutput;
  const sessionReachedTerminal = refreshedSession?.status === "completed" || refreshedSession?.status === "hardlocked";
  const pipelineFailed = !output || completedCount === 0 || !sessionReachedTerminal;

  return {
    output: output || "",
    failed: pipelineFailed,
    error: pipelineFailed ? (lastError || `Completed ${completedCount} phases, failed ${failedCount}`) : undefined,
  };
}

export async function runBenchmark(input: string): Promise<BenchmarkRunResult> {
  const results = await Promise.allSettled([
    runSinglePass(input),
    runPipelineForBenchmark(input),
  ]);

  const singlePassResult = results[0];
  const pipelineResult = results[1];

  const singlePassFailed = singlePassResult.status === "rejected";
  const singlePassOutput = singlePassResult.status === "fulfilled" ? singlePassResult.value : "";
  const singlePassError = singlePassResult.status === "rejected"
    ? (singlePassResult.reason instanceof Error ? singlePassResult.reason.message : String(singlePassResult.reason))
    : undefined;

  const pipelineSettled = pipelineResult.status === "fulfilled" ? pipelineResult.value : null;
  const pipelineFailed = pipelineResult.status === "rejected" || (pipelineSettled?.failed ?? true);
  const pipelineOutput = pipelineSettled?.output || "";
  const pipelineError = pipelineResult.status === "rejected"
    ? (pipelineResult.reason instanceof Error ? pipelineResult.reason.message : String(pipelineResult.reason))
    : pipelineSettled?.error;

  return {
    singlePassOutput,
    singlePassFailed,
    singlePassError,
    pipelineOutput,
    pipelineFailed,
    pipelineError,
  };
}
