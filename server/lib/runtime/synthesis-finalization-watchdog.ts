/**
 * Task #2915 — synthesis→finalization watchdog recovery.
 *
 * Root invariant: staleness is measured from synthesis completion, NEVER from
 * session creation. A long-running session whose synthesis completed seconds
 * ago is healthy and must not be pre-failed by the watchdog.
 */

import { storage } from "../../storage";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

export const DEFAULT_SYNTHESIS_FINALIZATION_GRACE_MS = 20 * 60 * 1000;

type TimeLike = string | number | Date | null | undefined;

function toEpochMs(value: TimeLike): number | null {
  if (value == null) return null;
  const ms = value instanceof Date
    ? value.getTime()
    : typeof value === "number"
      ? value
      : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export interface SynthesisFinalizationRecoveryInput {
  status: string | null | undefined;
  hasSynthesizedOutput: boolean;
  terminalStateLocked: boolean;
  synthesisFinishedAt?: TimeLike;
  finalSynthesisCompletedAt?: TimeLike;
  updatedAt?: TimeLike;
  nowMs?: number;
  graceMs?: number;
}

export interface SynthesisFinalizationRecoveryDecision {
  shouldRecover: boolean;
  anchorMs: number | null;
  synthesisAgeMs: number | null;
  reason:
    | "eligible"
    | "not_in_progress"
    | "no_synthesized_output"
    | "terminal_state_locked"
    | "missing_completion_anchor"
    | "within_grace_window";
  anchorSource: "synthesisFinishedAt" | "final_synthesis_completed" | "updatedAt" | null;
}

export interface SynthesisFinalizationWatchdogRecoveryResult {
  recovered: boolean;
  reason: string;
  synthesisAgeMs: number | null;
  anchorSource: SynthesisFinalizationRecoveryDecision["anchorSource"];
  publicationState?: string;
  publicationClass?: string;
  canonicalPublicationDecisionId?: string;
}

/**
 * Resolve the most authoritative timestamp marking the start of the
 * synthesis→finalization handoff grace window.
 *
 * Priority is deliberate:
 *  1. synthesisFinishedAt — canonical runtime metadata written atomically with
 *     synthesisStatus=completed
 *  2. final_synthesis_completed — durable audit boundary for older sessions
 *  3. updatedAt — conservative legacy fallback only
 */
export function resolveSynthesisFinalizationAnchor(input: Pick<
  SynthesisFinalizationRecoveryInput,
  "synthesisFinishedAt" | "finalSynthesisCompletedAt" | "updatedAt"
>): { anchorMs: number | null; anchorSource: SynthesisFinalizationRecoveryDecision["anchorSource"] } {
  const synthesisFinishedAtMs = toEpochMs(input.synthesisFinishedAt);
  if (synthesisFinishedAtMs !== null) {
    return { anchorMs: synthesisFinishedAtMs, anchorSource: "synthesisFinishedAt" };
  }

  const auditCompletedAtMs = toEpochMs(input.finalSynthesisCompletedAt);
  if (auditCompletedAtMs !== null) {
    return { anchorMs: auditCompletedAtMs, anchorSource: "final_synthesis_completed" };
  }

  const updatedAtMs = toEpochMs(input.updatedAt);
  if (updatedAtMs !== null) {
    return { anchorMs: updatedAtMs, anchorSource: "updatedAt" };
  }

  return { anchorMs: null, anchorSource: null };
}

export function evaluateSynthesisCompleteNotFinalizedRecovery(
  input: SynthesisFinalizationRecoveryInput,
): SynthesisFinalizationRecoveryDecision {
  if (input.status !== "in_progress") {
    return { shouldRecover: false, anchorMs: null, synthesisAgeMs: null, reason: "not_in_progress", anchorSource: null };
  }
  if (!input.hasSynthesizedOutput) {
    return { shouldRecover: false, anchorMs: null, synthesisAgeMs: null, reason: "no_synthesized_output", anchorSource: null };
  }
  if (input.terminalStateLocked) {
    return { shouldRecover: false, anchorMs: null, synthesisAgeMs: null, reason: "terminal_state_locked", anchorSource: null };
  }

  const { anchorMs, anchorSource } = resolveSynthesisFinalizationAnchor(input);
  if (anchorMs === null) {
    return { shouldRecover: false, anchorMs: null, synthesisAgeMs: null, reason: "missing_completion_anchor", anchorSource: null };
  }

  const nowMs = input.nowMs ?? Date.now();
  const synthesisAgeMs = Math.max(0, nowMs - anchorMs);
  const graceMs = input.graceMs ?? DEFAULT_SYNTHESIS_FINALIZATION_GRACE_MS;
  if (synthesisAgeMs <= graceMs) {
    return { shouldRecover: false, anchorMs, synthesisAgeMs, reason: "within_grace_window", anchorSource };
  }

  return { shouldRecover: true, anchorMs, synthesisAgeMs, reason: "eligible", anchorSource };
}

/**
 * Re-read and recover one session through the canonical publication authority.
 *
 * There is deliberately no terminal pre-write here. The old watchdog wrote a
 * terminal state before canonical publication, creating an illegal transition
 * race. The CPA is the established finalization-rescue authority and atomically
 * decides the correct terminal publication state from the durable artifacts.
 */
export async function recoverSynthesisCompleteNotFinalizedSession(
  sessionId: number,
  options: { nowMs?: number; graceMs?: number } = {},
): Promise<SynthesisFinalizationWatchdogRecoveryResult> {
  const nowMs = options.nowMs ?? Date.now();
  const graceMs = options.graceMs ?? DEFAULT_SYNTHESIS_FINALIZATION_GRACE_MS;

  const session = await storage.getSession(sessionId);
  if (!session) {
    return { recovered: false, reason: "session_missing", synthesisAgeMs: null, anchorSource: null };
  }

  const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) ?? {};
  const synthesizedOutput = typeof session.synthesizedOutput === "string" ? session.synthesizedOutput.trim() : "";

  // Only pay for the audit-log fallback when the canonical synthesisFinishedAt
  // metadata is absent/invalid. Current sessions should use the metadata path.
  let finalSynthesisCompletedAt: TimeLike = null;
  const canonicalFinishedAt = toEpochMs(
    typeof ai.synthesis_finished_at === "string" ? ai.synthesis_finished_at : null,
  );
  if (canonicalFinishedAt === null) {
    const logs = await storage.getAuditLogs(sessionId).catch(() => []);
    const completion = logs.find((log) => log.action === "final_synthesis_completed");
    finalSynthesisCompletedAt = completion?.createdAt ?? null;
  }

  const eligibility = evaluateSynthesisCompleteNotFinalizedRecovery({
    status: session.status,
    hasSynthesizedOutput: synthesizedOutput.length > 0,
    terminalStateLocked: ai.terminalStateLocked === true,
    synthesisFinishedAt: typeof ai.synthesis_finished_at === "string" ? ai.synthesis_finished_at : null,
    finalSynthesisCompletedAt,
    updatedAt: session.updatedAt,
    nowMs,
    graceMs,
  });

  if (!eligibility.shouldRecover) {
    return {
      recovered: false,
      reason: eligibility.reason,
      synthesisAgeMs: eligibility.synthesisAgeMs,
      anchorSource: eligibility.anchorSource,
    };
  }

  const sessionAgeMs = Math.max(0, nowMs - new Date(session.createdAt).getTime());
  await storage.createAuditLog({
    sessionId,
    action: "watchdog_synthesis_complete_not_finalized_recovery_started",
    details: {
      condition: "synthesis_complete_not_finalized",
      recovery_action: "canonical_finalize",
      outcome: "canonical_publication_recovery_started",
      watchdog: "stuck-session-1358",
      session_age_ms: sessionAgeMs,
      synthesis_age_ms: eligibility.synthesisAgeMs,
      synthesis_anchor_source: eligibility.anchorSource,
      synthesis_anchor_at: eligibility.anchorMs !== null ? new Date(eligibility.anchorMs).toISOString() : null,
      synthesized_output_len: synthesizedOutput.length,
      previous_status: session.status,
      terminal_state_locked: ai.terminalStateLocked === true,
      via: "canonical_publication_authority",
    },
  });

  const { runCanonicalPublicationForSession } = await import(
    "./terminal-outcome/canonical-publication-decision"
  );
  const { decision, persisted } = await runCanonicalPublicationForSession(
    storage,
    sessionId,
    {
      userInput: ((session as Record<string, unknown>).userInput as string | undefined) ?? "",
    },
  );

  const recoveryEvent = {
    detected_at: new Date(nowMs).toISOString(),
    condition: "synthesis_complete_not_finalized",
    session_age_ms: sessionAgeMs,
    synthesis_age_ms: eligibility.synthesisAgeMs,
    synthesis_anchor_source: eligibility.anchorSource,
    last_phase: session.currentPhaseIndex ?? 0,
    recovery_action: "canonical_finalize",
    outcome: "canonical_publication_recovery",
    watchdog: "stuck-session-1358",
    synthesized_output_len: synthesizedOutput.length,
    publication_state: decision.publicationState,
    publication_class: decision.publicationClass,
    reason_code: decision.reasonCode,
    canonical_publication_decision_id: persisted.canonicalPublicationDecisionId,
    via: "canonical_publication_authority",
  };

  await storage.updateSessionAdaptiveIntelligence(
    sessionId,
    { watchdogRecoveryEvent: recoveryEvent },
  ).catch((err: unknown) =>
    console.warn(
      `[WATCHDOG-RECOVERY][E] session=${sessionId} recovery metadata write failed (non-fatal):`,
      err instanceof Error ? err.message : String(err),
    ),
  );
  await storage.createAuditLog({
    sessionId,
    action: "watchdog_synthesis_complete_not_finalized_recovered",
    details: recoveryEvent,
  });

  return {
    recovered: true,
    reason: "canonical_publication_recovered",
    synthesisAgeMs: eligibility.synthesisAgeMs,
    anchorSource: eligibility.anchorSource,
    publicationState: decision.publicationState,
    publicationClass: decision.publicationClass,
    canonicalPublicationDecisionId: persisted.canonicalPublicationDecisionId,
  };
}
