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

import {
  archiveOldGeminiReceiptBodies,
  vacuumAuditLogs,
  PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS,
  type ArchiveStats,
  type VacuumAuditLogsResult,
} from "./audit-logger";
import { registerWorker } from "../background";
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
   * Task #873 — operator-alert state. `consecutiveFailures` resets to 0 on the
   * next successful run. `alertActive` flips true when the threshold is reached
   * and stays true until the next success clears it (preventing one alert per
   * tick). `alertThreshold` mirrors the configured value for visibility on the
   * /api/system/status surface.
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

const metrics: ReceiptArchiveMetrics = {
  enabled: false,
  intervalMs: 0,
  ageDays: PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS,
  totalRuns: 0,
  totalErrors: 0,
  lifetime: { rowsUpdated: 0, bodiesArchived: 0, bytesReclaimed: 0 },
  lastRun: null,
  recentRuns: [],
  lastError: null,
  lastVacuum: null,
  consecutiveFailures: 0,
  alertThreshold: resolveAlertThreshold(),
  alertActive: false,
  lastAlert: null,
};

export function getReceiptArchiveMetrics(): ReceiptArchiveMetrics {
  // Return a defensive copy so callers cannot mutate internal state.
  return {
    ...metrics,
    lifetime: { ...metrics.lifetime },
    lastRun: metrics.lastRun ? { ...metrics.lastRun } : null,
    recentRuns: metrics.recentRuns.map((r) => ({ ...r })),
    lastError: metrics.lastError ? { ...metrics.lastError } : null,
    lastVacuum: metrics.lastVacuum ? { ...metrics.lastVacuum } : null,
    lastAlert: metrics.lastAlert ? { ...metrics.lastAlert } : null,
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

function recordSuccess(stats: ArchiveStats, startedAt: number, finishedAt: number): void {
  metrics.lifetime.rowsUpdated += stats.rowsUpdated;
  metrics.lifetime.bodiesArchived += stats.bodiesArchived;
  metrics.lifetime.bytesReclaimed += stats.bytesReclaimed;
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
  metrics.lastRun = run;
  // Task #878 — push to head, drop from tail when over limit so the buffer
  // stays bounded regardless of how many manual runs an operator triggers.
  metrics.recentRuns.unshift(run);
  if (metrics.recentRuns.length > RECENT_RUNS_LIMIT) {
    metrics.recentRuns.length = RECENT_RUNS_LIMIT;
  }
}

function recordError(err: unknown): void {
  metrics.totalErrors += 1;
  metrics.consecutiveFailures += 1;
  metrics.lastError = {
    at: new Date().toISOString(),
    message: err instanceof Error ? err.message : String(err),
  };
}

/**
 * Task #873 — dispatch the persistent-failure alert exactly once per outage.
 *
 * Called after `recordError` whenever the consecutive-failure counter has just
 * reached the configured threshold. The function:
 *   - skips silently when alerting is disabled (threshold <= 0),
 *   - skips when an alert is already active for this outage (idempotent —
 *     prevents one email per tick),
 *   - sends an email via `sendOpsAlert`, and
 *   - records both the result (success or skip-reason) into `metrics.lastAlert`
 *     and an `archive_alert_dispatched` audit-log row for traceability.
 */
async function dispatchFailureAlert(): Promise<void> {
  const threshold = metrics.alertThreshold;
  if (threshold <= 0) return;
  if (metrics.consecutiveFailures < threshold) return;
  if (metrics.alertActive) return;

  // NOTE: do NOT mark `alertActive = true` until we know the dispatch
  // succeeded. Otherwise a transient SMTP outage at threshold-crossing
  // would silence the alarm forever — every subsequent failing tick
  // would short-circuit on the `alertActive` guard above. Leaving the
  // flag false on send-failure means the next failing tick (which is
  // still over threshold) will retry the dispatch until one succeeds.
  const at = new Date().toISOString();
  const errMessage = metrics.lastError?.message ?? "(unknown error)";
  const consecutive = metrics.consecutiveFailures;

  const subject = `[RESONANCE] Audit-log archive job failing — ${consecutive} consecutive failures`;
  const textBody = [
    "RESONANCE operator alert",
    "",
    `The Gemini receipt-body archive job (${RECEIPT_ARCHIVE_WORKER_NAME}) has failed for ${consecutive} consecutive ticks.`,
    "",
    `Last error: ${errMessage}`,
    `Last error at: ${metrics.lastError?.at ?? at}`,
    `Configured age threshold: ${metrics.ageDays} days`,
    `Configured interval: ${metrics.intervalMs} ms`,
    "",
    "Inspect full metrics at GET /api/system/status (admin) — see the `receiptArchive` block for run history, error counter, and last-vacuum status.",
    "",
    "This alert will not re-fire until the next successful run resets it.",
  ].join("\n");
  const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 640px; margin: 0 auto; padding: 20px;">
      <div style="background: #0a0c12; color: #e0e0e0; padding: 24px; border-radius: 8px;">
        <h1 style="font-size: 18px; color: #ff6b6b; margin: 0 0 16px 0;">RESONANCE Operator Alert</h1>
        <h2 style="font-size: 16px; color: #ffffff; margin: 0 0 12px 0;">Audit-log archive job failing</h2>
        <p style="font-size: 14px; line-height: 1.6; color: #b0b0b0;">
          The Gemini receipt-body archive job (<code>${escHtml(RECEIPT_ARCHIVE_WORKER_NAME)}</code>) has failed for
          <strong style="color:#ff6b6b;">${consecutive}</strong> consecutive ticks.
        </p>
        <div style="background: rgba(255,107,107,0.08); border: 1px solid rgba(255,107,107,0.25); border-radius: 6px; padding: 12px 16px; margin: 16px 0;">
          <p style="font-size: 12px; color: #888; margin: 0 0 4px 0;">Last error</p>
          <pre style="font-size: 13px; color: #ffd1d1; margin: 0; white-space: pre-wrap; font-family: monospace;">${escHtml(errMessage)}</pre>
        </div>
        <p style="font-size: 13px; color: #888;">Last error at: ${escHtml(metrics.lastError?.at ?? at)}</p>
        <p style="font-size: 13px; color: #888;">Inspect full metrics at <code>GET /api/system/status</code> (admin) — see the <code>receiptArchive</code> block.</p>
        <hr style="border: none; border-top: 1px solid #1a1e2e; margin: 20px 0;" />
        <p style="font-size: 11px; color: #666;">This alert will not re-fire until the next successful run resets it.</p>
      </div>
    </div>
  `;

  const result = await sendOpsAlert({ subject, htmlBody, textBody });
  // Only arm the alarm once a dispatch succeeds — see comment above. A failed
  // send still records `lastAlert` so admins can see the attempt + reason on
  // /api/system/status, but `alertActive` stays false so the next failing
  // tick will retry.
  if (result.sent) {
    metrics.alertActive = true;
  }
  metrics.lastAlert = {
    at,
    kind: "failure",
    consecutiveFailures: consecutive,
    dispatched: result.sent,
    reason: result.sent ? undefined : result.reason,
  };

  if (result.sent) {
    logRoute("error", "gemini receipt-body archive operator alert dispatched", {
      worker: RECEIPT_ARCHIVE_WORKER_NAME,
      consecutiveFailures: consecutive,
      threshold,
      recipient: result.email,
    });
  } else {
    logRoute("warn", "gemini receipt-body archive operator alert NOT dispatched (will retry on next failing tick)", {
      worker: RECEIPT_ARCHIVE_WORKER_NAME,
      consecutiveFailures: consecutive,
      threshold,
      reason: result.reason,
    });
  }

  try {
    await storage.createAuditLog({
      sessionId: null,
      action: "archive_alert_dispatched",
      details: {
        worker: RECEIPT_ARCHIVE_WORKER_NAME,
        consecutiveFailures: consecutive,
        threshold,
        dispatched: result.sent,
        reason: result.sent ? null : result.reason ?? null,
        lastError: errMessage,
        timestamp: Date.now(),
      },
    });
  } catch (auditErr) {
    logRoute("warn", "failed to write archive_alert_dispatched audit row", {
      worker: RECEIPT_ARCHIVE_WORKER_NAME,
      error: auditErr instanceof Error ? auditErr.message : String(auditErr),
    });
  }
}

/**
 * Task #873 — clear the alarm on the next successful tick. Mirrors
 * `dispatchFailureAlert`: idempotent (only fires when an alarm was active),
 * sends a recovery email, and writes an audit row so the timeline is
 * symmetric.
 */
async function dispatchRecoveryAlert(failuresBeforeRecovery: number): Promise<void> {
  if (!metrics.alertActive) return;
  metrics.alertActive = false;
  const at = new Date().toISOString();

  const subject = `[RESONANCE] Audit-log archive job recovered`;
  const textBody = [
    "RESONANCE operator alert (cleared)",
    "",
    `The Gemini receipt-body archive job (${RECEIPT_ARCHIVE_WORKER_NAME}) has run successfully and the failure alarm has been cleared.`,
    "",
    `Failures before recovery: ${failuresBeforeRecovery}`,
    `Recovered at: ${at}`,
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
        <p style="font-size: 13px; color: #888;">Failures before recovery: ${failuresBeforeRecovery}</p>
        <p style="font-size: 13px; color: #888;">Recovered at: ${at}</p>
        <hr style="border: none; border-top: 1px solid #1a1e2e; margin: 20px 0;" />
        <p style="font-size: 11px; color: #666;">Inspect full metrics at <code>GET /api/system/status</code> (admin).</p>
      </div>
    </div>
  `;

  const result = await sendOpsAlert({ subject, htmlBody, textBody });
  metrics.lastAlert = {
    at,
    kind: "recovery",
    consecutiveFailures: failuresBeforeRecovery,
    dispatched: result.sent,
    reason: result.sent ? undefined : result.reason,
  };

  if (result.sent) {
    logRoute("info", "gemini receipt-body archive recovery alert dispatched", {
      worker: RECEIPT_ARCHIVE_WORKER_NAME,
      failuresBeforeRecovery,
      recipient: result.email,
    });
  } else {
    logRoute("warn", "gemini receipt-body archive recovery alert NOT dispatched", {
      worker: RECEIPT_ARCHIVE_WORKER_NAME,
      failuresBeforeRecovery,
      reason: result.reason,
    });
  }

  try {
    await storage.createAuditLog({
      sessionId: null,
      action: "archive_alert_cleared",
      details: {
        worker: RECEIPT_ARCHIVE_WORKER_NAME,
        failuresBeforeRecovery,
        dispatched: result.sent,
        reason: result.sent ? null : result.reason ?? null,
        timestamp: Date.now(),
      },
    });
  } catch (auditErr) {
    logRoute("warn", "failed to write archive_alert_cleared audit row", {
      worker: RECEIPT_ARCHIVE_WORKER_NAME,
      error: auditErr instanceof Error ? auditErr.message : String(auditErr),
    });
  }
}

function recordVacuum(
  result: VacuumAuditLogsResult | { skipped: "no_rows_updated" | "disabled" },
): void {
  if ("skipped" in result) {
    metrics.lastVacuum = {
      at: new Date().toISOString(),
      ok: true,
      durationMs: 0,
      skipped: result.skipped,
    };
    return;
  }
  metrics.lastVacuum = {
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
  metrics.totalRuns += 1;
  const startedAt = Date.now();
  try {
    const stats = await archiveOldGeminiReceiptBodies({
      ageDays: PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS,
    });
    const finishedAt = Date.now();
    const failuresBeforeRecovery = metrics.consecutiveFailures;
    metrics.consecutiveFailures = 0;
    recordSuccess(stats, startedAt, finishedAt);
    // Task #873 — clear an active alarm when the job recovers.
    if (metrics.alertActive) {
      try {
        await dispatchRecoveryAlert(failuresBeforeRecovery);
      } catch (alertErr) {
        logRoute("warn", "gemini receipt-body archive recovery alert dispatch threw", {
          worker: RECEIPT_ARCHIVE_WORKER_NAME,
          error: alertErr instanceof Error ? alertErr.message : String(alertErr),
        });
      }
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
    recordError(err);
    logRoute("error", "gemini receipt-body archive run failed", {
      worker: RECEIPT_ARCHIVE_WORKER_NAME,
      error: err instanceof Error ? err.message : String(err),
      consecutiveFailures: metrics.consecutiveFailures,
    });
    // Task #873 — fire the persistent-failure alert once per outage. Wrapped
    // in try/catch so an alert-side failure cannot mask the original archive
    // failure (which we still re-throw below for the worker loop).
    try {
      await dispatchFailureAlert();
    } catch (alertErr) {
      logRoute("warn", "gemini receipt-body archive failure alert dispatch threw", {
        worker: RECEIPT_ARCHIVE_WORKER_NAME,
        error: alertErr instanceof Error ? alertErr.message : String(alertErr),
      });
    }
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
    metrics.enabled = false;
    metrics.disabledReason = "PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS <= 0";
    metrics.intervalMs = 0;
    metrics.ageDays = PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS;
    logRoute("info", "gemini receipt-body archive scheduler disabled", {
      worker: RECEIPT_ARCHIVE_WORKER_NAME,
      reason: metrics.disabledReason,
    });
    return;
  }

  const intervalMs = resolveArchiveIntervalMs();
  metrics.enabled = true;
  metrics.disabledReason = undefined;
  metrics.intervalMs = intervalMs;
  metrics.ageDays = PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS;
  metrics.alertThreshold = resolveAlertThreshold();

  registerWorker({
    name: RECEIPT_ARCHIVE_WORKER_NAME,
    intervalMs,
    runOnStart: false,
    task: async () => {
      try {
        await runReceiptArchiveOnce();
      } catch {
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
