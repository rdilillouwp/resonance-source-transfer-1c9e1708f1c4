// Synthetic benchmark runner. Drives a model through a protocol definition
// outside the production session lifecycle and records terminal status
// against the synthetic session row purely for benchmark bookkeeping. Not a
// production writer of terminal truth — exempt from the V2 single-writer
// invariant. The build-time guard
// (`scripts/check-terminal-writer-uniqueness.ts`) explicitly allowlists this
// file under `HELPER_CALL_EXEMPT_PREFIXES`.
import { callModel } from "../runtime/providers";
import { WorkloadClass } from "../runtime/concurrency-throttle";
import { OPENAI_DEFAULT_MODEL, OPENAI_MINI_MODEL } from "../runtime/providers/model-defaults";
import { storage } from "../../storage";
import { legacyWriteSessionStatusColumns } from "../runtime/terminal-outcome/legacy-fallback";
import type { ProtocolDefinition } from "../runtime/types";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

export interface BenchmarkModelConfig {
  baselineModel: string;
  pipelineModel: string;
}

export const DEFAULT_MODEL_CONFIG: BenchmarkModelConfig = {
  baselineModel: OPENAI_DEFAULT_MODEL,
  pipelineModel: OPENAI_DEFAULT_MODEL,
};

export const AVAILABLE_MODELS = [
  { id: OPENAI_DEFAULT_MODEL, label: "GPT-5", tier: "flagship" },
  { id: OPENAI_MINI_MODEL, label: "GPT-5 Mini", tier: "mid" },
  { id: "gpt-4.1-nano", label: "GPT-4.1 Nano", tier: "budget" },
] as const;

export interface BenchmarkRunResult {
  singlePassOutput: string;
  singlePassFailed: boolean;
  singlePassError?: string;
  pipelineOutput: string;
  pipelineFailed: boolean;
  pipelineError?: string;
  pipelineAdaptiveIntelligence?: Record<string, unknown> | null;
  pipelineSessionId?: number | null;
}

// BASELINE RULES (non-negotiable — do NOT revert):
// - NO system prompt: baseline must be raw user message only so the comparison is meaningful
// - NO hardcoded model: model param is always passed explicitly by the calling harness via
//   config.baselineModel (see DEFAULT_MODEL_CONFIG / AVAILABLE_MODELS above); the default
//   parameter is a fallback ONLY for direct test invocations, not for production call paths
// - skipInspection: true is kept — zero protocol middleware involvement, this is the control group
// - maxTokens: 8192 to avoid artificial truncation
// NOTE: This is the benchmark-internal baseline, not the public session baseline.
// Public session baselines use getDefaultModelForProvider() from providers/index.ts.
export async function runSinglePass(input: string, model: string = OPENAI_DEFAULT_MODEL): Promise<string> {
  const result = await callModel({
    provider: "openai",
    modelSelectionMode: "exact",
    providerFallback: false,
    role: "benchmark_runner_judge",
    model,
    messages: [
      { role: "user", content: input },
    ],
    maxTokens: 8192,
    skipInspection: true,
    workloadClass: WorkloadClass.BACKGROUND,
  });
  return result.output;
}

export async function runPipelineForBenchmark(input: string, _model: string = OPENAI_DEFAULT_MODEL): Promise<{ output: string; failed: boolean; error?: string; adaptiveIntelligence?: Record<string, unknown> | null; sessionId?: number | null }> {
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

  const routePhases = (await storage.getSession(session.id))?.phaseRoute ?? null;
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
      // The benchmark candidate is the normal RESONANCE runtime. It must not
      // inject an exact or preferred model override; the canonical production
      // waterfall chooses the strongest healthy model/provider exactly as it
      // does for website/API/canary sessions. `_model` is retained only for
      // backwards-compatible callers that still pass a pipelineModel field.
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
    await legacyWriteSessionStatusColumns(session.id, "completed", completedCount);
  }

  const refreshedSession = isTerminal ? finalSession : await storage.getSession(session.id);
  const dbOutput = refreshedSession?.standardOutput || "";
  const output = dbOutput || lastSuccessfulOutput;
  const sessionReachedTerminal = refreshedSession?.status === "completed" || refreshedSession?.status === "hardlocked";
  const pipelineFailed = !output || completedCount === 0 || !sessionReachedTerminal;
  const sessionAI = (refreshedSession?.adaptiveIntelligence as AdaptiveIntelligenceShape) || null;

  return {
    output: output || "",
    failed: pipelineFailed,
    error: pipelineFailed ? (lastError || `Completed ${completedCount} phases, failed ${failedCount}`) : undefined,
    adaptiveIntelligence: sessionAI as unknown as Record<string, unknown>,
    sessionId: session.id,
  };
}

export async function runBenchmark(input: string, modelConfig?: BenchmarkModelConfig): Promise<BenchmarkRunResult> {
  const config = modelConfig || DEFAULT_MODEL_CONFIG;

  const results = await Promise.allSettled([
    runSinglePass(input, config.baselineModel),
    runPipelineForBenchmark(input, config.pipelineModel),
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
    pipelineAdaptiveIntelligence: pipelineSettled?.adaptiveIntelligence || null,
    pipelineSessionId: pipelineSettled?.sessionId ?? null,
  };
}
