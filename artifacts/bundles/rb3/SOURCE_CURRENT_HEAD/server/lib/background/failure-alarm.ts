// Task #877 — Reusable persistent-failure alarm for background workers.
//
// Captures the operator-alerting state machine that was previously inlined in
// `server/lib/runtime/receipt-archive-scheduler.ts` (consecutive-failure
// counter, threshold check, idempotent dispatch, recovery clear, audit row)
// so other recurring workers (stuck-session-watchdog,
// finalization-rescue-watchdog, ghost-session-watchdog, future schedulers)
// can adopt it without reimplementing the same control flow.
//
// Behavior pinned by tests:
//   - `recordError` increments the consecutive-failure counter and the
//     lifetime totalErrors counter, captures `lastError`, and — when the
//     threshold is reached AND no alarm is currently armed — invokes
//     `sendFailureAlert` exactly once. The alarm only arms (`alertActive`
//     flips true) when the dispatch reports `sent: true`; a transient
//     SMTP outage at threshold-crossing therefore retries on the next
//     failing tick instead of being silenced forever.
//   - `recordSuccess` resets the consecutive counter to 0 and, if the alarm
//     was armed, invokes `sendRecoveryAlert` once and disarms.
//   - Threshold <= 0 disables alerting entirely (no dispatch, no audit row).
//   - Audit-event writes are best-effort — a failure is logged at warn but
//     never propagates to the worker.
//   - Both `sendFailureAlert` and `sendRecoveryAlert` are wrapped in
//     try/catch so an alert-side failure cannot mask the original worker
//     error (callers always re-throw the worker error themselves).
//
// Callers are responsible for the actual email content (subject / html /
// text body) and any audit-row schema. The helper simply orchestrates the
// state transitions, the dispatch idempotency, and the structured logging.

import { logRoute } from "../logging/route-logger";

export interface AlertDispatchResult {
  sent: boolean;
  reason?: string;
  email?: string;
}

export interface FailureAlertContext {
  workerName: string;
  consecutiveFailures: number;
  threshold: number;
  lastError: { at: string; message: string } | null;
  at: string;
}

export interface RecoveryAlertContext {
  workerName: string;
  threshold: number;
  failuresBeforeRecovery: number;
  lastError: { at: string; message: string } | null;
  at: string;
}

export type AuditEventKind = "failure" | "recovery";

export interface FailureAlarmSnapshot {
  workerName: string;
  threshold: number;
  consecutiveFailures: number;
  totalErrors: number;
  alertActive: boolean;
  lastError: { at: string; message: string } | null;
  lastAlert: {
    at: string;
    kind: AuditEventKind;
    consecutiveFailures: number;
    dispatched: boolean;
    reason?: string;
  } | null;
}

export interface CreateFailureAlarmOptions {
  /** Stable worker identifier — used for log lines and ctx.workerName. */
  workerName: string;
  /**
   * Consecutive-failure threshold at which a failure alert is dispatched.
   * Values <= 0 disable alerting entirely.
   */
  threshold: number;
  /** Caller-supplied failure-email composer + sender. */
  sendFailureAlert: (ctx: FailureAlertContext) => Promise<AlertDispatchResult>;
  /** Caller-supplied recovery-email composer + sender. */
  sendRecoveryAlert: (ctx: RecoveryAlertContext) => Promise<AlertDispatchResult>;
  /**
   * Optional best-effort audit-row writer. Invoked after each dispatch
   * attempt (success or skip) so admins can trace the alert history. A
   * thrown error is logged at warn but never propagates.
   *
   * The (kind, ctx) pair is a discriminated union: `kind === "failure"`
   * narrows ctx to `FailureAlertContext`, and `kind === "recovery"`
   * narrows ctx to `RecoveryAlertContext`. Callers can branch on `kind`
   * to access kind-specific fields without ad-hoc shape casts.
   */
  recordAuditEvent?: (
    ...args:
      | ["failure", FailureAlertContext, AlertDispatchResult]
      | ["recovery", RecoveryAlertContext, AlertDispatchResult]
  ) => Promise<void>;
}

export interface FailureAlarm {
  recordSuccess(): Promise<void>;
  recordError(err: unknown): Promise<void>;
  snapshot(): FailureAlarmSnapshot;
  /** Test helper — wipes counters and disarms the alarm. */
  reset(): void;
}

// ─── Task #881 — process-wide registry of background-worker failure alarms ───
// Every alarm created via `createFailureAlarm` auto-registers itself by
// `workerName` so admins can see "which background jobs are currently in
// alarm" at a glance through GET /api/system/status. The registry holds
// references to the live alarms (not copies) so each call to
// `getRegisteredFailureAlarmSnapshots()` returns an up-to-date snapshot.
//
// Re-creating an alarm with the same workerName replaces the previous
// entry — this keeps the list deterministic in tests and reflects the
// only-one-instance-per-worker invariant in production (workers register
// at module load / bind time exactly once).
const registry = new Map<string, FailureAlarm>();

/** Number of alarms currently registered. Useful for tests. */
export function getRegisteredFailureAlarmCount(): number {
  return registry.size;
}

/**
 * Returns a snapshot of every registered alarm, sorted by workerName for
 * stable ordering. Each snapshot is a defensive copy via the alarm's own
 * `snapshot()` method — callers cannot mutate internal state.
 */
export function getRegisteredFailureAlarmSnapshots(): FailureAlarmSnapshot[] {
  return Array.from(registry.values())
    .map((a) => a.snapshot())
    .sort((a, b) => a.workerName.localeCompare(b.workerName));
}

/** Test helper — clears every registered alarm. NOT for production code. */
export function __resetFailureAlarmRegistryForTests(): void {
  registry.clear();
}

export function createFailureAlarm(opts: CreateFailureAlarmOptions): FailureAlarm {
  const state: FailureAlarmSnapshot = {
    workerName: opts.workerName,
    threshold: opts.threshold,
    consecutiveFailures: 0,
    totalErrors: 0,
    alertActive: false,
    lastError: null,
    lastAlert: null,
  };

  async function safeAuditWriteFailure(
    ctx: FailureAlertContext,
    result: AlertDispatchResult,
  ): Promise<void> {
    if (!opts.recordAuditEvent) return;
    try {
      await opts.recordAuditEvent("failure", ctx, result);
    } catch (auditErr) {
      logRoute("warn", "failure-alarm audit-event write failed", {
        worker: state.workerName,
        kind: "failure",
        error: auditErr instanceof Error ? auditErr.message : String(auditErr),
      });
    }
  }

  async function safeAuditWriteRecovery(
    ctx: RecoveryAlertContext,
    result: AlertDispatchResult,
  ): Promise<void> {
    if (!opts.recordAuditEvent) return;
    try {
      await opts.recordAuditEvent("recovery", ctx, result);
    } catch (auditErr) {
      logRoute("warn", "failure-alarm audit-event write failed", {
        worker: state.workerName,
        kind: "recovery",
        error: auditErr instanceof Error ? auditErr.message : String(auditErr),
      });
    }
  }

  async function dispatchFailureAlert(): Promise<void> {
    if (state.threshold <= 0) return;
    if (state.consecutiveFailures < state.threshold) return;
    if (state.alertActive) return;

    const at = new Date().toISOString();
    const ctx: FailureAlertContext = {
      workerName: state.workerName,
      consecutiveFailures: state.consecutiveFailures,
      threshold: state.threshold,
      lastError: state.lastError ? { ...state.lastError } : null,
      at,
    };

    let result: AlertDispatchResult;
    try {
      result = await opts.sendFailureAlert(ctx);
    } catch (err) {
      result = { sent: false, reason: err instanceof Error ? err.message : String(err) };
      logRoute("warn", "failure-alarm sendFailureAlert threw", {
        worker: state.workerName,
        error: result.reason,
      });
    }

    // Only arm the alarm once a dispatch succeeds — otherwise a transient
    // SMTP outage at threshold-crossing would silence the alarm forever.
    if (result.sent) state.alertActive = true;
    state.lastAlert = {
      at,
      kind: "failure",
      consecutiveFailures: state.consecutiveFailures,
      dispatched: result.sent,
      reason: result.sent ? undefined : result.reason,
    };

    if (result.sent) {
      logRoute("error", "operator failure alert dispatched", {
        worker: state.workerName,
        consecutiveFailures: state.consecutiveFailures,
        threshold: state.threshold,
        recipient: result.email,
      });
    } else {
      logRoute(
        "warn",
        "operator failure alert NOT dispatched (will retry on next failing tick)",
        {
          worker: state.workerName,
          consecutiveFailures: state.consecutiveFailures,
          threshold: state.threshold,
          reason: result.reason,
        },
      );
    }

    await safeAuditWriteFailure(ctx, result);
  }

  async function dispatchRecoveryAlert(failuresBeforeRecovery: number): Promise<void> {
    if (!state.alertActive) return;
    state.alertActive = false;
    const at = new Date().toISOString();
    const ctx: RecoveryAlertContext = {
      workerName: state.workerName,
      threshold: state.threshold,
      failuresBeforeRecovery,
      lastError: state.lastError ? { ...state.lastError } : null,
      at,
    };

    let result: AlertDispatchResult;
    try {
      result = await opts.sendRecoveryAlert(ctx);
    } catch (err) {
      result = { sent: false, reason: err instanceof Error ? err.message : String(err) };
      logRoute("warn", "failure-alarm sendRecoveryAlert threw", {
        worker: state.workerName,
        error: result.reason,
      });
    }

    state.lastAlert = {
      at,
      kind: "recovery",
      consecutiveFailures: failuresBeforeRecovery,
      dispatched: result.sent,
      reason: result.sent ? undefined : result.reason,
    };

    if (result.sent) {
      logRoute("info", "operator recovery alert dispatched", {
        worker: state.workerName,
        failuresBeforeRecovery,
        recipient: result.email,
      });
    } else {
      logRoute("warn", "operator recovery alert NOT dispatched", {
        worker: state.workerName,
        failuresBeforeRecovery,
        reason: result.reason,
      });
    }

    await safeAuditWriteRecovery(ctx, result);
  }

  const alarm: FailureAlarm = {
    async recordSuccess() {
      const failuresBeforeRecovery = state.consecutiveFailures;
      state.consecutiveFailures = 0;
      if (state.alertActive) {
        await dispatchRecoveryAlert(failuresBeforeRecovery);
      }
    },
    async recordError(err: unknown) {
      state.totalErrors += 1;
      state.consecutiveFailures += 1;
      state.lastError = {
        at: new Date().toISOString(),
        message: err instanceof Error ? err.message : String(err),
      };
      await dispatchFailureAlert();
    },
    snapshot() {
      return {
        ...state,
        lastError: state.lastError ? { ...state.lastError } : null,
        lastAlert: state.lastAlert ? { ...state.lastAlert } : null,
      };
    },
    reset() {
      state.consecutiveFailures = 0;
      state.totalErrors = 0;
      state.alertActive = false;
      state.lastError = null;
      state.lastAlert = null;
    },
  };

  // Task #881 — register on creation so /api/system/status can enumerate
  // every alarm without each worker having to wire itself up to the route.
  registry.set(opts.workerName, alarm);

  return alarm;
}
