import { storage } from "../../storage";
import type { PhaseExecutionResult } from "./types";
import { extractSymbolsFromPhase2Output } from "./symbol-extractor";
import { assembleOutputBundle } from "./output-bundle-assembler";
import { runCrossRunPatternDetection } from "./cross-run-pattern-engine";
import { runEmergenceDetection } from "./emergence-detector";
import { postRunPatternExtraction } from "./resonance-pattern-registry";

export type TelemetryEventType =
  | "module_started"
  | "module_completed"
  | "retry_scheduled"
  | "retry_exhausted"
  | "run_completed";

export interface TelemetryEvent {
  event: TelemetryEventType;
  timestamp_ms: number;
  run_id: string;
  module_id: string;
  module_type: string;
  attempt: number;
  status?: string;
  outcome?: string;
  validation_errors?: string[];
  retries?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  phase_count?: number;
  ef_count?: number;
}

export async function logTelemetryEvent(
  sessionId: number,
  event: TelemetryEvent
): Promise<void> {
  await storage.createAuditLog({
    sessionId,
    action: "telemetry_event",
    details: event as unknown as Record<string, unknown>,
  });
}

export interface AuditEntry {
  sessionId: number;
  phaseExecutionId?: number;
  action: string;
  prompt?: string;
  output?: string;
  details?: Record<string, unknown>;
}

export async function logPhaseExecution(
  sessionId: number,
  phaseExecutionId: number,
  result: PhaseExecutionResult
): Promise<void> {
  await storage.createAuditLog({
    sessionId,
    phaseExecutionId,
    action: result.status === "passed" ? "phase_passed" : result.status === "hardlocked" ? "hardlock_triggered" : result.status === "knowledge_gap" ? "knowledge_gap_detected" : "phase_failed",
    prompt: result.prompt,
    output: result.output,
    details: {
      phaseId: result.phaseId,
      phaseName: result.phaseName,
      validatorResults: result.validatorResults,
      retries: result.retries,
      promptHash: result.promptHash,
      model: result.model,
      provider: result.provider,
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
      hardlockReason: result.hardlockReason,
      failureLocation: {
        file: "server/lib/runtime/executors/phase-executor.ts",
        function: "executePhase",
        phase: result.phaseId,
        module: "PhaseExecutor",
      },
    },
  });

  // Fire-and-forget: extract symbols from Phase 2 output after it passes
  if (result.phaseId === "phase_2" && result.status === "passed" && result.output) {
    extractSymbolsFromPhase2Output(result.output, sessionId).catch(() => {});
  }

  // Fire-and-forget: assemble output bundle after Phase 24 passes
  if (result.phaseId === "phase_24" && result.status === "passed") {
    assembleOutputBundle(sessionId).catch(async (err: any) => {
      try {
        await storage.createAuditLog({ sessionId, action: "bundle_assembly_failed", details: { error: err?.message ?? String(err) } });
      } catch { }
    });

    runEmergenceDetection(sessionId).catch(async (err: any) => {
      try {
        await storage.createAuditLog({ sessionId: null, action: "emergence_detection_failed", details: { sessionId, error: err?.message ?? String(err) } });
      } catch { }
    });

    const attemptCrossRunScan = async (attempt: number = 0) => {
      const maxAttempts = 8;
      const delayMs = Math.min(5000 * Math.pow(1.5, attempt), 30000);
      try {
        const sess = await storage.getSession(sessionId);
        if (sess && sess.status === "completed") {
          await runCrossRunPatternDetection(sessionId);
          postRunPatternExtraction(sessionId).catch(async (err: any) => {
            try {
              await storage.createAuditLog({ sessionId, action: "resonance_pattern_extraction_failed", details: { error: err?.message ?? String(err) } });
            } catch { }
          });
        } else if (attempt < maxAttempts) {
          setTimeout(() => attemptCrossRunScan(attempt + 1), delayMs);
        } else {
          await storage.createAuditLog({ sessionId, action: "cross_run_pattern_detection_skipped", details: { reason: "Session not completed after max retries", attempts: maxAttempts } });
        }
      } catch (err: any) {
        try {
          await storage.createAuditLog({ sessionId, action: "cross_run_pattern_detection_failed", details: { error: err?.message ?? String(err), attempt } });
        } catch { }
      }
    };
    setTimeout(() => attemptCrossRunScan(0), 3000);
  }
}

export async function logHardlock(
  sessionId: number,
  phaseId: string,
  reason: string,
  breachType: string,
  prompt?: string
): Promise<void> {
  await storage.createAuditLog({
    sessionId,
    phaseExecutionId: undefined,
    action: "hardlock_triggered",
    prompt,
    output: undefined,
    details: {
      phaseId,
      breachType,
      reason,
      severity: "HARDLOCK",
      timestamp: new Date().toISOString(),
      failureLocation: {
        file: "server/lib/runtime/hardlock-manager.ts",
        function: "triggerHardlock",
        phase: phaseId,
        module: "HardlockManager",
      },
    },
  });
}

export async function logRetry(
  sessionId: number,
  phaseExecutionId: number,
  phaseId: string,
  attemptNumber: number,
  corrections: string[],
  retryType: "content_failure" | "external_constraint" = "content_failure"
): Promise<void> {
  await storage.createAuditLog({
    sessionId,
    phaseExecutionId,
    action: "retry_triggered",
    details: {
      phaseId,
      attemptNumber,
      corrections,
      retryType,
      failureLocation: {
        file: "server/lib/runtime/retry-manager.ts",
        function: "executeWithRetry",
        phase: phaseId,
        module: "RetryManager",
      },
    },
  });
}

export async function logSessionEvent(
  sessionId: number,
  action: string,
  details: Record<string, unknown>
): Promise<void> {
  await storage.createAuditLog({
    sessionId,
    action,
    details,
  });
}

export async function logRuntimeSpine(
  sessionId: number,
  phaseId: string,
  spine: Record<string, unknown>
): Promise<void> {
  await storage.createAuditLog({
    sessionId,
    action: "runtime_spine",
    details: { phaseId, spine },
  });
}

export async function logSecurityViolation(
  sessionId: number,
  violation: string,
  matchedContent: string,
  messageRole: string,
  phaseId?: string
): Promise<void> {
  await storage.createAuditLog({
    sessionId,
    action: "security_violation",
    details: {
      violationType: "PROTOCOL_ISOLATION_BREACH",
      violation,
      matchedContent,
      messageRole,
      phaseId,
      severity: "CRITICAL",
      timestamp: new Date().toISOString(),
      enforcement: "PROMPT_INSPECTOR",
      message: "Attempt to expose protocol internals to AI model was blocked and logged.",
      failureLocation: {
        file: "server/lib/runtime/providers/index.ts",
        function: "callModel",
        module: "PromptInspector",
      },
    },
  });
}
