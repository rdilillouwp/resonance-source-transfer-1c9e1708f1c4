// Task #880 — Operator-alert wiring for the stuck-session and ghost-session
// watchdogs registered in `server/routes.ts`. These factories compose the
// shared `createFailureAlarm` helper (Task #877) with worker-specific email
// bodies, audit-log action names, and an env-driven consecutive-failure
// threshold. The factories take their dependencies (`storage`,
// `sendOpsAlert`) by injection so the alarm wiring can be exercised by a
// unit test without spinning up the full Express app.
//
// Behavior pinned by tests:
//   - Threshold is read from a worker-specific env var, falling back to a
//     small default so a deployment without the override still escalates a
//     persistent outage.
//   - Below-threshold failures do not dispatch (delegated to the shared
//     alarm); the first failing tick at threshold dispatches exactly once,
//     and the next successful tick clears the alarm and dispatches a
//     recovery email idempotently.
//   - Audit rows use the action names exported from this module so the
//     admin audit trail is grep-able for both watchdogs.

import type { IStorage } from "../../storage";
import type { NotificationResult } from "../email-service";
import {
  createFailureAlarm,
  type FailureAlarm,
} from "./failure-alarm";

export const STUCK_SESSION_WATCHDOG_NAME = "stuck-session-watchdog";
export const GHOST_SESSION_WATCHDOG_NAME = "ghost-session-watchdog";

export const STUCK_SESSION_ALERT_AUDIT_ACTION = "stuck_session_alert_dispatched";
export const STUCK_SESSION_RECOVERY_AUDIT_ACTION = "stuck_session_alert_cleared";
export const GHOST_SESSION_ALERT_AUDIT_ACTION = "ghost_session_alert_dispatched";
export const GHOST_SESSION_RECOVERY_AUDIT_ACTION = "ghost_session_alert_cleared";

export const STUCK_SESSION_ALERT_THRESHOLD_ENV = "STUCK_SESSION_ALERT_THRESHOLD";
export const GHOST_SESSION_ALERT_THRESHOLD_ENV = "GHOST_SESSION_ALERT_THRESHOLD";

export const STUCK_SESSION_ALERT_DEFAULT_THRESHOLD = 5;
export const GHOST_SESSION_ALERT_DEFAULT_THRESHOLD = 5;

export type SendOpsAlertFn = (opts: {
  subject: string;
  htmlBody: string;
  textBody: string;
  recipientEmail?: string | null;
}) => Promise<NotificationResult>;

export interface WatchdogAlarmDeps {
  storage: Pick<IStorage, "createAuditLog">;
  sendOpsAlert: SendOpsAlertFn;
  /** Optional override; when omitted the env var (or default) is used. */
  threshold?: number;
}

function escAlertHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function readThreshold(envName: string, fallback: number): number {
  const raw = process.env[envName];
  if (typeof raw !== "string" || raw.length === 0) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
}

interface WatchdogAlarmCopy {
  workerName: string;
  failureSubject: (consecutiveFailures: number) => string;
  failureSummary: string;
  consequence: string;
  recoverySubject: string;
  failureAuditAction: string;
  recoveryAuditAction: string;
}

function buildWatchdogAlarm(
  copy: WatchdogAlarmCopy,
  threshold: number,
  deps: WatchdogAlarmDeps,
): FailureAlarm {
  return createFailureAlarm({
    workerName: copy.workerName,
    threshold,
    sendFailureAlert: async (ctx) => {
      const errMessage = ctx.lastError?.message ?? "(unknown error)";
      return deps.sendOpsAlert({
        subject: copy.failureSubject(ctx.consecutiveFailures),
        textBody: [
          "RESONANCE operator alert",
          "",
          `${copy.failureSummary} (${ctx.workerName}) has failed for ${ctx.consecutiveFailures} consecutive ticks.`,
          "",
          `Last error: ${errMessage}`,
          `Last error at: ${ctx.lastError?.at ?? ctx.at}`,
          "",
          copy.consequence,
          "Inspect via GET /api/system/status (admin).",
          "",
          "This alert will not re-fire until the next successful tick resets it.",
        ].join("\n"),
        htmlBody:
          `<pre style="font-family:monospace;">[RESONANCE] ${escAlertHtml(copy.failureSummary)}\n\n` +
          `Worker: ${escAlertHtml(ctx.workerName)}\n` +
          `Consecutive failures: ${ctx.consecutiveFailures}\n` +
          `Last error: ${escAlertHtml(errMessage)}</pre>`,
      });
    },
    sendRecoveryAlert: async (ctx) => {
      return deps.sendOpsAlert({
        subject: copy.recoverySubject,
        textBody: [
          "RESONANCE operator alert (cleared)",
          "",
          `The worker (${ctx.workerName}) has run successfully and the failure alarm has been cleared.`,
          "",
          `Failures before recovery: ${ctx.failuresBeforeRecovery}`,
          `Recovered at: ${ctx.at}`,
        ].join("\n"),
        htmlBody:
          `<pre style="font-family:monospace;">[RESONANCE] ${escAlertHtml(copy.recoverySubject)}\n\n` +
          `Worker: ${escAlertHtml(ctx.workerName)}\n` +
          `Failures before recovery: ${ctx.failuresBeforeRecovery}</pre>`,
      });
    },
    recordAuditEvent: async (kind, ctx, result) => {
      if (kind === "failure") {
        await deps.storage.createAuditLog({
          sessionId: null,
          action: copy.failureAuditAction,
          details: {
            worker: ctx.workerName,
            kind,
            dispatched: result.sent,
            reason: result.sent ? null : result.reason ?? null,
            consecutiveFailures: ctx.consecutiveFailures,
            timestamp: Date.now(),
          },
        });
      } else {
        await deps.storage.createAuditLog({
          sessionId: null,
          action: copy.recoveryAuditAction,
          details: {
            worker: ctx.workerName,
            kind,
            dispatched: result.sent,
            reason: result.sent ? null : result.reason ?? null,
            failuresBeforeRecovery: ctx.failuresBeforeRecovery,
            timestamp: Date.now(),
          },
        });
      }
    },
  });
}

export function createStuckSessionWatchdogAlarm(deps: WatchdogAlarmDeps): FailureAlarm {
  const threshold =
    deps.threshold ??
    readThreshold(STUCK_SESSION_ALERT_THRESHOLD_ENV, STUCK_SESSION_ALERT_DEFAULT_THRESHOLD);
  return buildWatchdogAlarm(
    {
      workerName: STUCK_SESSION_WATCHDOG_NAME,
      failureSubject: (n) =>
        `[RESONANCE] Stuck-session watchdog failing — ${n} consecutive failures`,
      failureSummary: "The stuck-session watchdog",
      consequence:
        "Sessions stalled mid-protocol will not be auto-restarted or auto-failed until this worker recovers.",
      recoverySubject: "[RESONANCE] Stuck-session watchdog recovered",
      failureAuditAction: STUCK_SESSION_ALERT_AUDIT_ACTION,
      recoveryAuditAction: STUCK_SESSION_RECOVERY_AUDIT_ACTION,
    },
    threshold,
    deps,
  );
}

export function createGhostSessionWatchdogAlarm(deps: WatchdogAlarmDeps): FailureAlarm {
  const threshold =
    deps.threshold ??
    readThreshold(GHOST_SESSION_ALERT_THRESHOLD_ENV, GHOST_SESSION_ALERT_DEFAULT_THRESHOLD);
  return buildWatchdogAlarm(
    {
      workerName: GHOST_SESSION_WATCHDOG_NAME,
      failureSubject: (n) =>
        `[RESONANCE] Ghost-session watchdog failing — ${n} consecutive failures`,
      failureSummary: "The ghost-session watchdog",
      consequence:
        "Sessions that never recorded user input or never produced phase activity will not be auto-failed and their credits will not be restored until this worker recovers.",
      recoverySubject: "[RESONANCE] Ghost-session watchdog recovered",
      failureAuditAction: GHOST_SESSION_ALERT_AUDIT_ACTION,
      recoveryAuditAction: GHOST_SESSION_RECOVERY_AUDIT_ACTION,
    },
    threshold,
    deps,
  );
}
