import { executePhase } from "./executors/phase-executor";
import type { ProtocolDefinition, PhaseExecutionContext } from "./types";
import { storage } from "../../storage";

export const testTimingStore = new Map<number, { testStartMs: number; testEndMs?: number }>();

export async function runTestMode(
  sessionId: number,
  input: string,
  provider: string,
  protocol: ProtocolDefinition,
  userApiKey?: string,
  inputContentType?: "interpretive" | "factual",
  imageData?: string
): Promise<void> {
  const phases = protocol.definition.phases;
  const testStartMs = Date.now();

  testTimingStore.set(sessionId, { testStartMs });

  const phaseContexts: PhaseExecutionContext[] = phases.map((phase, index) => ({
    sessionId,
    phaseDefinition: phase,
    phaseIndex: index,
    provider,
    userInput: input,
    priorOutputs: {},
    userApiKey,
    inputContentType,
    imageData,
    isAdminRun: true,
  }));

  const results = await Promise.allSettled(phaseContexts.map(ctx => executePhase(ctx)));

  const testEndMs = Date.now();

  testTimingStore.set(sessionId, { testStartMs, testEndMs });

  const anyHardlocked = results.some(
    r => r.status === "fulfilled" && r.value.status === "hardlocked"
  );
  const finalStatus = anyHardlocked ? "hardlocked" : "completed";

  await storage.updateSessionStatus(sessionId, finalStatus, phases.length);
}
