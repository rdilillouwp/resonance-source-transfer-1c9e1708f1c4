import { storage } from "../../storage";
import type { PhaseExecutionResult } from "./types";
import { extractSymbolsFromPhase2Output } from "./symbol-extractor";
import { assembleOutputBundle } from "./output-bundle-assembler";

export type TelemetryEventType =
  | "module_started"
  | "module_completed"
  | "retry_scheduled"
  | "retry_exhausted"
  | "run_completed"
  | "phase_timeout"
  | "governor_classification";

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
  timeout_ms?: number;
  tier?: string;
  composite_score?: number;
  hard_override?: boolean;
  [key: string]: unknown;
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
      validatorResults: result.validatorResults ? { ...result.validatorResults } : undefined,
      retries: result.retries,
      promptHash: result.promptHash,
      model: result.model,
      provider: result.provider,
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
      hardlockReason: result.hardlockReason,
      // Task #601: per-phase route relevance trace (persisted into canonical audit entry)
      routeCompatibility: result.routeCompatibility,
      selectionReason: result.selectionReason,
      suppressionReason: result.suppressionReason,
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
    extractSymbolsFromPhase2Output(result.output, sessionId).catch(err => console.error(`[audit-logger] Symbol extraction from Phase 2 failed for session ${sessionId}:`, err));
  }

  // Fire-and-forget: assemble output bundle after Phase 24 passes
  if (result.phaseId === "phase_24" && result.status === "passed") {
    assembleOutputBundle(sessionId).catch(async (err: any) => {
      try {
        await storage.createAuditLog({ sessionId, action: "bundle_assembly_failed", details: { error: err?.message ?? String(err) } });
      } catch (innerErr) { console.error(`[audit-logger] Failed to log bundle assembly failure for session ${sessionId}:`, innerErr); }
    });
    // Analysis pipeline (emergence, cross-run, resonance) is now triggered by the sequencer
    // completion path in routes.ts to ensure it runs for ALL completed sessions, not just
    // those where phase_24 specifically passes.
  }
}

export async function logHardlock(
  sessionId: number,
  phaseId: string,
  reason: string,
  breachType: string,
  prompt?: string,
  failingRules?: { ruleId: string; ruleName: string; evidence?: string; severity: string; message?: string }[]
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
      failingRules: failingRules || [],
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
  retryType: "content_failure" | "external_constraint" | "infrastructure_retry" = "content_failure"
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

export interface SubmittedLiveInputFlags {
  contradictions: Array<{ id: string; text: string }>;
  assumptions: Array<{ id: string; text: string }>;
  missingContext: Array<{ id: string; text: string }>;
  difficultyEstimate?: string;
  counts: { contradictions: number; assumptions: number; missingContext: number };
  submittedAt: string;
}

// Task #783: Read back the live-input flags persisted at run submission so the
// run's narration can echo "we submitted with these N known gaps".
export async function getSubmittedLiveInputFlags(
  sessionId: number
): Promise<SubmittedLiveInputFlags | null> {
  const logs = await storage.getAuditLogs(sessionId);
  // Pick the most recent matching entry deterministically. getAuditLogs returns
  // rows ordered by createdAt DESC, but we re-sort defensively in case a future
  // change relaxes that ordering.
  const matching = logs
    .filter((l) => l.action === "live_input_flags_submitted")
    .sort((a, b) => {
      const at = a.createdAt instanceof Date ? a.createdAt.getTime() : 0;
      const bt = b.createdAt instanceof Date ? b.createdAt.getTime() : 0;
      return bt - at;
    });
  const entry = matching[0];
  if (!entry || !entry.details) return null;
  const details = entry.details as Record<string, unknown>;
  const sanitizeList = (v: unknown): Array<{ id: string; text: string }> => {
    if (!Array.isArray(v)) return [];
    return v
      .map((it) => {
        if (!it || typeof it !== "object") return null;
        const r = it as Record<string, unknown>;
        const id = typeof r.id === "string" ? r.id : null;
        const text = typeof r.text === "string" ? r.text : null;
        if (!id || !text) return null;
        return { id, text };
      })
      .filter((x): x is { id: string; text: string } => x !== null);
  };
  const contradictions = sanitizeList(details.contradictions);
  const assumptions = sanitizeList(details.assumptions);
  const missingContext = sanitizeList(details.missingContext);
  const difficultyEstimate = typeof details.difficultyEstimate === "string" ? details.difficultyEstimate : undefined;
  const countsRaw = details.counts && typeof details.counts === "object" ? details.counts as Record<string, unknown> : {};
  const counts = {
    contradictions: typeof countsRaw.contradictions === "number" ? countsRaw.contradictions : contradictions.length,
    assumptions: typeof countsRaw.assumptions === "number" ? countsRaw.assumptions : assumptions.length,
    missingContext: typeof countsRaw.missingContext === "number" ? countsRaw.missingContext : missingContext.length,
  };
  if (counts.contradictions + counts.assumptions + counts.missingContext === 0) {
    return null;
  }
  return {
    contradictions,
    assumptions,
    missingContext,
    difficultyEstimate,
    counts,
    submittedAt:
      entry.createdAt instanceof Date
        ? entry.createdAt.toISOString()
        : typeof entry.createdAt === "string"
          ? entry.createdAt
          : "",
  };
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

export interface EnterpriseAuditInput {
  sessionId: number;
  input: string;
  constraints: Record<string, string>;
  decision: string;
  risk: string;
  reasoningFingerprint: string;
  confidence: number;
  executionPath: string[];
  proofHash: string;
  modelParameters?: Record<string, unknown>;
}

export async function logEnterpriseAuditEntry(
  data: EnterpriseAuditInput
): Promise<void> {
  const now = new Date().toISOString();
  await storage.createEnterpriseAuditEntry({
    sessionId: data.sessionId,
    input: data.input,
    constraints: data.constraints,
    decision: data.decision,
    risk: data.risk,
    reasoningFingerprint: data.reasoningFingerprint,
    confidence: data.confidence,
    executionPath: data.executionPath,
    proofHash: data.proofHash,
    timestamps: {
      decisionAt: now,
      auditLoggedAt: now,
    },
    metadata: data.modelParameters ? { modelParameters: data.modelParameters } : null,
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
