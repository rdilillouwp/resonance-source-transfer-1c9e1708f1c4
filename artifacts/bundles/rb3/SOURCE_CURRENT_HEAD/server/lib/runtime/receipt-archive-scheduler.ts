// Task #868 — Schedule the Gemini receipt-body archival job to run
// automatically inside the running server.
//
// The underlying job lives in `audit-logger.ts` (`archiveOldGeminiReceiptBodies`)
// and was previously only invokable through the manual CLI script
// (`scripts/archive-gemini-receipt-bodies.ts`).  Without a recurring run the
// audit_logs table re-grows on its own.  This module wires the job into the
// shared background-worker registry so:
//   - it runs on a recurring interval (configurable, default 24h),
//   - each run emits a structured log line with the run stats,
//   - a small in-memory metrics object captures the most recent run + lifetime
//     totals so the existing admin observability surface can read them, and
//   - the schedule is disabled cleanly when
//     `PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS` is `<= 0`.
//
// Task #877 — the persistent-failure alarm (consecutive-failure counter,
// idempotent failure/recovery dispatch, audit row) was extracted into the
// reusable `createFailureAlarm` helper. This module now composes the alarm
// with task-specific email bodies and exposes the alarm snapshot through the
// same `getReceiptArchiveMetrics()` shape callers already consume — there is
// no behavioral change. See `server/lib/background/failure-alarm.ts`.

import {
  archiveOldGeminiReceiptBodies,
  vacuumAuditLogs,
  PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS,
  type ArchiveStats,
  type VacuumAuditLogsResult,
} from "./audit-logger";
import { registerWorker } from "../background";
import {
  createFailureAlarm,
  type FailureAlertContext,
  type RecoveryAlertContext,
  type AuditEventKind,
  type AlertDispatchResult,
} from "../background/failure-alarm";
import { logRoute } from "../logging/route-logger";
import { sendOpsAlert } from "../email-service";
import { storage } from "../../storage";

const DEFAULT_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24h
const MIN_INTERVAL_MS = 60_000; // 1 minute floor (mainly for tests / aggressive ops)
const DEFAULT_ALERT_THRESHOLD = 3;
/**
 * Task #878 — size of the in-memory rolling buffer of recent successful runs
 * surfaced to admins via /api/system/status. Operators triggering several
 * back-to-back manual runs can confirm each one moved bodies (or not) without
 * tailing logs.
 */
const RECENT_RUNS_LIMIT = 10;

export const RECEIPT_ARCHIVE_WORKER_NAME = "gemini-receipt-archive";

/**
 * Resolve the consecutive-failure threshold at which an operator alert is
 * dispatched. Configured via `PROVIDER_RECEIPT_BODY_ARCHIVE_ALERT_THRESHOLD`,
 * defaults to 3. Values <=0 disable alerting entirely.
 */
export function resolveAlertThreshold(
  raw: string | undefined = process.env.PROVIDER_RECEIPT_BODY_ARCHIVE_ALERT_THRESHOLD,
): number {
  if (typeof raw !== "string" || raw.length === 0) return DEFAULT_ALERT_THRESHOLD;
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_ALERT_THRESHOLD;
  return Math.floor(n);
}

/**
 * Resolve the recurring interval from
 * `PROVIDER_RECEIPT_BODY_ARCHIVE_INTERVAL_MS`. Falls back to 24h. Values below
 * the safety floor are clamped so a misconfiguration cannot busy-loop.
 */
export function resolveArchiveIntervalMs(
  raw: string | undefined = process.env.PROVIDER_RECEIPT_BODY_ARCHIVE_INTERVAL_MS,
): number {
  if (typeof raw !== "string" || raw.length === 0) return DEFAULT_INTERVAL_MS;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_INTERVAL_MS;
  return Math.max(MIN_INTERVAL_MS, Math.floor(n));
}

export interface ReceiptArchiveRun {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  cutoffIso: string;
  sessionsScanned: number;
  rowsScanned: number;
  rowsUpdated: number;
  bodiesArchived: number;
  bytesReclaimed: number;
}

export interface ReceiptArchiveMetrics {
  /** True when the scheduler is wired up and running. */
  enabled: boolean;
  /** Reason the scheduler is disabled (only set when enabled === false). */
  disabledReason?: string;
  /** Configured interval between runs, in milliseconds. */
  intervalMs: number;
  /** Configured age threshold (days) used by every run. */
  ageDays: number;
  /** Number of times the job has been invoked since process start. */
  totalRuns: number;
  /** Number of runs that threw before completing. */
  totalErrors: number;
  /** Lifetime totals across every successful run since process start. */
  lifetime: {
    rowsUpdated: number;
    bodiesArchived: number;
    bytesReclaimed: number;
  };
  /** Snapshot of the most recent run (or null if none have completed). */
  lastRun: ReceiptArchiveRun | null;
  /**
   * Task #878 — rolling buffer of the most recent successful runs (newest
   * first), capped at `RECENT_RUNS_LIMIT`. Mirrors the per-field shape of
   * `lastRun`. Empty when no runs have completed yet.
   */
  recentRuns: ReceiptArchiveRun[];
  /** Snapshot of the most recent error (or null if none). */
  lastError: {
    at: string;
    message: string;
  } | null;
  /** Snapshot of the most recent vacuum invocation (or null if none). */
  lastVacuum: {
    at: string;
    ok: boolean;
    durationMs: number;
    error?: string;
    skipped?: "no_rows_updated" | "disabled";
  } | null;
  /**
   * Task #873 — operator-alert state. Shape preserved for back-compat with
   * the admin /api/system/status surface; values now come from the shared
   * `createFailureAlarm` helper (#877).
   */
  consecutiveFailures: number;
  alertThreshold: number;
  alertActive: boolean;
  lastAlert: {
    at: string;
    kind: "failure" | "recovery";
    consecutiveFailures: number;
    dispatched: boolean;
    reason?: string;
  } | null;
}

interface InternalRunMetrics {
  enabled: boolean;
  disabledReason?: string;
  intervalMs: number;
  ageDays: number;
  totalRuns: number;
  lifetime: { rowsUpdated: number; bodiesArchived: number; bytesReclaimed: number };
  lastRun: ReceiptArchiveMetrics["lastRun"];
  recentRuns: ReceiptArchiveRun[];
  lastVacuum: ReceiptArchiveMetrics["lastVacuum"];
}

const runMetrics: InternalRunMetrics = {
  enabled: false,
  intervalMs: 0,
  ageDays: PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS,
  totalRuns: 0,
  lifetime: { rowsUpdated: 0, bodiesArchived: 0, bytesReclaimed: 0 },
  lastRun: null,
  recentRuns: [],
  lastVacuum: null,
};

const escHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function buildFailureEmail(ctx: FailureAlertContext): {
  subject: string;
  textBody: string;
  htmlBody: string;
} {
  const errMessage = ctx.lastError?.message ?? "(unknown error)";
  const subject = `[RESONANCE] Audit-log archive job failing — ${ctx.consecutiveFailures} consecutive failures`;
  const textBody = [
    "RESONANCE operator alert",
    "",
    `The Gemini receipt-body archive job (${ctx.workerName}) has failed for ${ctx.consecutiveFailures} consecutive ticks.`,
    "",
    `Last error: ${errMessage}`,
    `Last error at: ${ctx.lastError?.at ?? ctx.at}`,
    `Configured age threshold: ${runMetrics.ageDays} days`,
    `Configured interval: ${runMetrics.intervalMs} ms`,
    "",
    "Inspect full metrics at GET /api/system/status (admin) — see the `receiptArchive` block for run history, error counter, and last-vacuum status.",
    "",
    "This alert will not re-fire until the next successful run resets it.",
  ].join("\n");
  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 640px; margin: 0 auto; padding: 20px;">
      <div style="background: #0a0c12; color: #e0e0e0; padding: 24px; border-radius: 8px;">
        <h1 style="font-size: 18px; color: #ff6b6b; margin: 0 0 16px 0;">RESONANCE Operator Alert</h1>
        <h2 style="font-size: 16px; color: #ffffff; margin: 0 0 12px 0;">Audit-log archive job failing</h2>
        <p style="font-size: 14px; line-height: 1.6; color: #b0b0b0;">
          The Gemini receipt-body archive job (<code>${escHtml(ctx.workerName)}</code>) has failed for
          <strong style="color:#ff6b6b;">${ctx.consecutiveFailures}</strong> consecutive ticks.
        </p>
        <div style="background: rgba(255,107,107,0.08); border: 1px solid rgba(255,107,107,0.25); border-radius: 6px; padding: 12px 16px; margin: 16px 0;">
          <p style="font-size: 12px; color: #888; margin: 0 0 4px 0;">Last error</p>
          <pre style="font-size: 13px; color: #ffd1d1; margin: 0; white-space: pre-wrap; font-family: monospace;">${escHtml(errMessage)}</pre>
        </div>
        <p style="font-size: 13px; color: #888;">Last error at: ${escHtml(ctx.lastError?.at ?? ctx.at)}</p>
        <p style="font-size: 13px; color: #888;">Inspect full metrics at <code>GET /api/system/status</code> (admin) — see the <code>receiptArchive</code> block.</p>
        <hr style="border: none; border-top: 1px solid #1a1e2e; margin: 20px 0;" />
        <p style="font-size: 11px; color: #666;">This alert will not re-fire until the next successful run resets it.</p>
      </div>
    </div>
  `;
  return { subject, textBody, htmlBody };
}

function buildRecoveryEmail(ctx: RecoveryAlertContext): {
  subject: string;
  textBody: string;
  htmlBody: string;
} {
  const subject = `[RESONANCE] Audit-log archive job recovered`;
  const textBody = [
    "RESONANCE operator alert (cleared)",
    "",
    `The Gemini receipt-body archive job (${ctx.workerName}) has run successfully and the failure alarm has been cleared.`,
    "",
    `Failures before recovery: ${ctx.failuresBeforeRecovery}`,
    `Recovered at: ${ctx.at}`,
    "",
    "Inspect full metrics at GET /api/system/status (admin) — see the `receiptArchive` block.",
  ].join("\n");
  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 640px; margin: 0 auto; padding: 20px;">
      <div style="background: #0a0c12; color: #e0e0e0; padding: 24px; border-radius: 8px;">
        <h1 style="font-size: 18px; color: #4ade80; margin: 0 0 16px 0;">RESONANCE Operator Alert (Cleared)</h1>
        <h2 style="font-size: 16px; color: #ffffff; margin: 0 0 12px 0;">Audit-log archive job recovered</h2>
        <p style="font-size: 14px; line-height: 1.6; color: #b0b0b0;">
          The Gemini receipt-body archive job has run successfully and the failure alarm has been cleared.
        </p>
        <p style="font-size: 13px; color: #888;">Failures before recovery: ${ctx.failuresBeforeRecovery}</p>
        <p style="font-size: 13px; color: #888;">Recovered at: ${escHtml(ctx.at)}</p>
        <hr style="border: none; border-top: 1px solid #1a1e2e; margin: 20px 0;" />
        <p style="font-size: 11px; color: #666;">Inspect full metrics at <code>GET /api/system/status</code> (admin).</p>
      </div>
    </div>
  `;
  return { subject, textBody, htmlBody };
}

const alarm = createFailureAlarm({
  workerName: RECEIPT_ARCHIVE_WORKER_NAME,
  threshold: resolveAlertThreshold(),
  sendFailureAlert: async (ctx) => {
    const { subject, textBody, htmlBody } = buildFailureEmail(ctx);
    return sendOpsAlert({ subject, htmlBody, textBody });
  },
  sendRecoveryAlert: async (ctx) => {
    const { subject, textBody, htmlBody } = buildRecoveryEmail(ctx);
    return sendOpsAlert({ subject, htmlBody, textBody });
  },
  recordAuditEvent: async (kind: AuditEventKind, ctx, result: AlertDispatchResult) => {
    if (kind === "failure") {
      const fctx = ctx as FailureAlertContext;
      await storage.createAuditLog({
        sessionId: null,
        action: "archive_alert_dispatched",
        details: {
          worker: fctx.workerName,
          consecutiveFailures: fctx.consecutiveFailures,
          threshold: fctx.threshold,
          dispatched: result.sent,
          reason: result.sent ? null : result.reason ?? null,
          lastError: fctx.lastError?.message ?? "(unknown error)",
          timestamp: Date.now(),
        },
      });
    } else {
      const rctx = ctx as RecoveryAlertContext;
      await storage.createAuditLog({
        sessionId: null,
        action: "archive_alert_cleared",
        details: {
          worker: rctx.workerName,
          failuresBeforeRecovery: rctx.failuresBeforeRecovery,
          dispatched: result.sent,
          reason: result.sent ? null : result.reason ?? null,
          timestamp: Date.now(),
        },
      });
    }
  },
});

export function getReceiptArchiveMetrics(): ReceiptArchiveMetrics {
  const a = alarm.snapshot();
  return {
    enabled: runMetrics.enabled,
    disabledReason: runMetrics.disabledReason,
    intervalMs: runMetrics.intervalMs,
    ageDays: runMetrics.ageDays,
    totalRuns: runMetrics.totalRuns,
    totalErrors: a.totalErrors,
    lifetime: { ...runMetrics.lifetime },
    lastRun: runMetrics.lastRun ? { ...runMetrics.lastRun } : null,
    recentRuns: runMetrics.recentRuns.map((r) => ({ ...r })),
    lastError: a.lastError ? { ...a.lastError } : null,
    lastVacuum: runMetrics.lastVacuum ? { ...runMetrics.lastVacuum } : null,
    consecutiveFailures: a.consecutiveFailures,
    alertThreshold: a.threshold,
    alertActive: a.alertActive,
    lastAlert: a.lastAlert ? { ...a.lastAlert } : null,
  };
}

/**
 * Whether the scheduler should issue `VACUUM (ANALYZE) audit_logs` after a
 * successful real archive run that updated >=1 row. Mirrors the manual
 * script's default-on behavior. Set `PROVIDER_RECEIPT_BODY_ARCHIVE_VACUUM=0`
 * (or `false`/`no`) to opt out — useful when chaining maintenance with an
 * external vacuum cadence.
 */
export function isVacuumEnabled(
  raw: string | undefined = process.env.PROVIDER_RECEIPT_BODY_ARCHIVE_VACUUM,
): boolean {
  if (typeof raw !== "string" || raw.length === 0) return true;
  const v = raw.trim().toLowerCase();
  return !(v === "0" || v === "false" || v === "no" || v === "off");
}

function recordRunSuccess(stats: ArchiveStats, startedAt: number, finishedAt: number): void {
  runMetrics.lifetime.rowsUpdated += stats.rowsUpdated;
  runMetrics.lifetime.bodiesArchived += stats.bodiesArchived;
  runMetrics.lifetime.bytesReclaimed += stats.bytesReclaimed;
  const run: ReceiptArchiveRun = {
    startedAt: new Date(startedAt).toISOString(),
    finishedAt: new Date(finishedAt).toISOString(),
    durationMs: finishedAt - startedAt,
    cutoffIso: stats.cutoffIso,
    sessionsScanned: stats.sessionsScanned,
    rowsScanned: stats.rowsScanned,
    rowsUpdated: stats.rowsUpdated,
    bodiesArchived: stats.bodiesArchived,
    bytesReclaimed: stats.bytesReclaimed,
  };
  runMetrics.lastRun = run;
  // Task #878 — push to head, drop from tail when over limit so the buffer
  // stays bounded regardless of how many manual runs an operator triggers.
  runMetrics.recentRuns.unshift(run);
  if (runMetrics.recentRuns.length > RECENT_RUNS_LIMIT) {
    runMetrics.recentRuns.length = RECENT_RUNS_LIMIT;
  }
}

function recordVacuum(
  result: VacuumAuditLogsResult | { skipped: "no_rows_updated" | "disabled" },
): void {
  if ("skipped" in result) {
    runMetrics.lastVacuum = {
      at: new Date().toISOString(),
      ok: true,
      durationMs: 0,
      skipped: result.skipped,
    };
    return;
  }
  runMetrics.lastVacuum = {
    at: new Date().toISOString(),
    ok: result.ok,
    durationMs: result.durationMs,
    error: result.error,
  };
}

/**
 * Run the archival job once and record metrics + a structured log line.
 * Exported so callers (and tests) can trigger an out-of-band run.
 */
export async function runReceiptArchiveOnce(): Promise<ArchiveStats | null> {
  if (PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS <= 0) return null;
  // Count attempted invocations (success + failure) so totalRuns matches the
  // documented "invoked since process start" semantic.
  runMetrics.totalRuns += 1;
  const startedAt = Date.now();
  try {
    const stats = await archiveOldGeminiReceiptBodies({
      ageDays: PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS,
    });
    const finishedAt = Date.now();
    recordRunSuccess(stats, startedAt, finishedAt);
    // Task #877 — alarm helper handles the recovery-alert dispatch + audit row
    // when a previously armed alarm is cleared.
    try {
      await alarm.recordSuccess();
    } catch (alertErr) {
      logRoute("warn", "gemini receipt-body archive recovery alert dispatch threw", {
        worker: RECEIPT_ARCHIVE_WORKER_NAME,
        error: alertErr instanceof Error ? alertErr.message : String(alertErr),
      });
    }
    logRoute("info", "gemini receipt-body archive run complete", {
      worker: RECEIPT_ARCHIVE_WORKER_NAME,
      ageDays: PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS,
      cutoffIso: stats.cutoffIso,
      sessionsScanned: stats.sessionsScanned,
      rowsScanned: stats.rowsScanned,
      rowsUpdated: stats.rowsUpdated,
      bodiesArchived: stats.bodiesArchived,
      bytesReclaimed: stats.bytesReclaimed,
      durationMs: finishedAt - startedAt,
    });

    // After a real run that updated >=1 row, mirror the manual script's
    // behavior and issue a targeted VACUUM so freed TOAST/heap pages return
    // to the filesystem instead of waiting for autovacuum. A vacuum failure
    // is logged as a warning but does NOT fail the recurring tick — the
    // archive itself succeeded and autovacuum will eventually catch up.
    if (stats.rowsUpdated === 0) {
      recordVacuum({ skipped: "no_rows_updated" });
    } else if (!isVacuumEnabled()) {
      recordVacuum({ skipped: "disabled" });
      logRoute("info", "gemini receipt-body archive vacuum skipped (disabled)", {
        worker: RECEIPT_ARCHIVE_WORKER_NAME,
      });
    } else {
      try {
        const v = await vacuumAuditLogs();
        recordVacuum(v);
        if (v.ok) {
          logRoute("info", "gemini receipt-body archive vacuum complete", {
            worker: RECEIPT_ARCHIVE_WORKER_NAME,
            durationMs: v.durationMs,
          });
        } else {
          logRoute("warn", "gemini receipt-body archive vacuum failed", {
            worker: RECEIPT_ARCHIVE_WORKER_NAME,
            durationMs: v.durationMs,
            error: v.error,
          });
        }
      } catch (vErr) {
        recordVacuum({ ok: false, durationMs: 0, error: vErr instanceof Error ? vErr.message : String(vErr) });
        logRoute("warn", "gemini receipt-body archive vacuum threw", {
          worker: RECEIPT_ARCHIVE_WORKER_NAME,
          error: vErr instanceof Error ? vErr.message : String(vErr),
        });
      }
    }

    return stats;
  } catch (err) {
    // Task #877 — alarm helper handles consecutive-failure tracking, the
    // idempotent failure-alert dispatch, and the audit row. Wrapped in
    // try/catch so an alert-side failure cannot mask the original archive
    // failure (which we still re-throw below for the worker loop).
    try {
      await alarm.recordError(err);
    } catch (alertErr) {
      logRoute("warn", "gemini receipt-body archive failure alert dispatch threw", {
        worker: RECEIPT_ARCHIVE_WORKER_NAME,
        error: alertErr instanceof Error ? alertErr.message : String(alertErr),
      });
    }
    const snap = alarm.snapshot();
    logRoute("error", "gemini receipt-body archive run failed", {
      worker: RECEIPT_ARCHIVE_WORKER_NAME,
      error: err instanceof Error ? err.message : String(err),
      consecutiveFailures: snap.consecutiveFailures,
    });
    throw err;
  }
}

/**
 * Register the recurring archival worker. Idempotent — calling twice is safe
 * (the underlying registry replaces an existing worker with the same name).
 *
 * Disabled cleanly (no worker registered) when the configured age threshold
 * is <= 0; the metrics surface still reports `enabled: false` with a reason.
 */
export function startReceiptArchiveScheduler(): void {
  if (PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS <= 0) {
    runMetrics.enabled = false;
    runMetrics.disabledReason = "PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS <= 0";
    runMetrics.intervalMs = 0;
    runMetrics.ageDays = PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS;
    logRoute("info", "gemini receipt-body archive scheduler disabled", {
      worker: RECEIPT_ARCHIVE_WORKER_NAME,
      reason: runMetrics.disabledReason,
    });
    return;
  }

  const intervalMs = resolveArchiveIntervalMs();
  runMetrics.enabled = true;
  runMetrics.disabledReason = undefined;
  runMetrics.intervalMs = intervalMs;
  runMetrics.ageDays = PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS;

  registerWorker({
    name: RECEIPT_ARCHIVE_WORKER_NAME,
    intervalMs,
    runOnStart: false,
    task: async () => {
      try {
        await runReceiptArchiveOnce();
      } catch (err: unknown) {
        console.warn('[RECEIPT-ARCHIVE-SCHEDULER] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
        // Already logged + recorded inside runReceiptArchiveOnce; swallow so
        // the recurring loop continues for the next tick.
      }
    },
  });

  logRoute("info", "gemini receipt-body archive scheduler started", {
    worker: RECEIPT_ARCHIVE_WORKER_NAME,
    intervalMs,
    ageDays: PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS,
  });
}
