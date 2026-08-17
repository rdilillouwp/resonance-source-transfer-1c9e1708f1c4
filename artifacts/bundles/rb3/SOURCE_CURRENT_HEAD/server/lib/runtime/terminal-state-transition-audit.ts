// ═══════════════════════════════════════════════════════════════════════════
// TERMINAL STATE TRANSITION AUDIT — Task #1648
//
// Emits a TERMINAL_STATE_TRANSITION_APPLIED audit event at every canonical
// terminal write point in the runtime (finalization gate, watchdog, repair
// scanner, orchestration cap, startup recovery, hardlock, etc.).
//
// Each event captures exactly the fields needed to reproduce a complete
// session lifecycle trace without archaeological reconstruction from
// scattered DB rows.
//
// NO PII, prompt text, or user content in any field — enforced at the
// type level by omitting those fields from TerminalStateTransitionPayload.
//
// Design contract:
//   - All emit functions are fire-and-forget: a logging failure NEVER
//     blocks or throws into the write path.
//   - `terminalStateLocked=true` means the session was ALREADY in a
//     terminal status before this write. Any such event is queryable as
//     a double-terminalization anomaly:
//       SELECT * FROM audit_logs
//         WHERE action='TERMINAL_STATE_TRANSITION_APPLIED'
//           AND (details->>'terminalStateLocked')::boolean = true
//   - Existing WATCHDOG_CANONICAL_FAILURE_CLOSURE and REPAIR_PASS_APPLIED
//     events are preserved; this event is additive, not a replacement.
// ═══════════════════════════════════════════════════════════════════════════

export const TERMINAL_STATE_TRANSITION_EVENT = "TERMINAL_STATE_TRANSITION_APPLIED";

/**
 * Structured payload for every canonical terminal state write.
 * All fields are scalar/boolean/null — no user content, no PII.
 */
export interface TerminalStateTransitionPayload {
  /** The session being mutated. */
  sessionId: number;
  /** `sessions.status` immediately before this write (null if unknown). */
  previousStatus: string | null;
  /** `sessions.status` being written. */
  nextStatus: string | null;
  /** `sessions.publication_state` immediately before this write. */
  previousPublicationState: string | null;
  /** `sessions.publication_state` being written. */
  nextPublicationState: string | null;
  /**
   * Code-path identifier for the specific write callsite.
   * E.g. `finalization.gate`, `watchdog.stuck_sweep`,
   * `orchestration_cap.fallback`, `repair_scanner.pass`,
   * `storage.markSessionFailedWithRetry`.
   */
  writerPath: string;
  /**
   * Subsystem category for coarse grouping.
   * E.g. `finalization`, `watchdog`, `repair_scanner`, `storage`.
   */
  sourceSubsystem: string;
  /** Human-readable closure reason (no user content). */
  closureReason: string | null;
  /** V2 publication reason code, if available at the write callsite. */
  publicationReasonCode: string | null;
  /** Whether the TERMINAL_OUTCOME_V2 feature flag was active for this write. */
  v2Enabled: boolean;
  /**
   * True when the session was ALREADY in a terminal status before this
   * write. Events with terminalStateLocked=true represent double-
   * terminalization anomalies and are queryable directly.
   */
  terminalStateLocked: boolean;
  /** True when a watchdog triggered or co-triggered this write. */
  watchdogInvolved: boolean;
  /** True when this write is a repair-scanner publication_state repair. */
  repairInvolved: boolean;
  /** True when the orchestration-cap fallback path triggered this write. */
  orchestrationCapInvolved: boolean;
  /** ISO-8601 timestamp of the emit call (not the DB write commit time). */
  timestamp: string;
}

const TERMINAL_STATUSES = new Set([
  "failed",
  "completed",
  "completed_with_errors",
  "knowledge_gap",
  "hardlocked",
  "hardlocked_reviewable",
]);

/**
 * Returns true when `status` is one of the five canonical terminal statuses.
 * Used to detect `terminalStateLocked` before a write.
 */
export function isTerminalStatusForAudit(status: string | null | undefined): boolean {
  if (!status) return false;
  return TERMINAL_STATUSES.has(status);
}

/**
 * Duck-typed write interface — accepts IStorage or any object with
 * createAuditLog. Avoids importing IStorage and creating circular deps.
 */
interface AuditLogWritable {
  createAuditLog(entry: {
    sessionId: number;
    action: string;
    details?: Record<string, unknown> | null;
  }): Promise<unknown>;
}

/**
 * Fire-and-forget emit of TERMINAL_STATE_TRANSITION_APPLIED.
 *
 * Never throws — a logging failure must not interrupt the write path.
 * Inner Promise rejection is swallowed via .catch(() => {}). Outer
 * try/catch guards synchronous throws (e.g. missing method on a test mock).
 */
export function emitTerminalStateTransition(
  storage: AuditLogWritable,
  payload: TerminalStateTransitionPayload,
): void {
  try {
    storage.createAuditLog({
      sessionId: payload.sessionId,
      action: TERMINAL_STATE_TRANSITION_EVENT,
      details: {
        sessionId: payload.sessionId,
        previousStatus: payload.previousStatus,
        nextStatus: payload.nextStatus,
        previousPublicationState: payload.previousPublicationState,
        nextPublicationState: payload.nextPublicationState,
        writerPath: payload.writerPath,
        sourceSubsystem: payload.sourceSubsystem,
        closureReason: payload.closureReason,
        publicationReasonCode: payload.publicationReasonCode,
        v2Enabled: payload.v2Enabled,
        terminalStateLocked: payload.terminalStateLocked,
        watchdogInvolved: payload.watchdogInvolved,
        repairInvolved: payload.repairInvolved,
        orchestrationCapInvolved: payload.orchestrationCapInvolved,
        timestamp: payload.timestamp,
      },
    }).catch((err: unknown) => console.warn('[TERMINAL-STATE-TRANSITION-AUDIT] createAuditLog failed (non-fatal):', err instanceof Error ? err.message : String(err)));
  } catch (err: unknown) {
    console.warn('[TERMINAL-STATE-TRANSITION-AUDIT] emit failed synchronously (non-fatal):', err instanceof Error ? err.message : String(err));
  }
}
