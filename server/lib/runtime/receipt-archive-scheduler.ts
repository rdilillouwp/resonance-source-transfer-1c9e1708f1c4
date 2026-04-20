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
  PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS,
  type ArchiveStats,
} from "./audit-logger";
import { registerWorker } from "../background";
import { logRoute } from "../logging/route-logger";

const DEFAULT_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24h
const MIN_INTERVAL_MS = 60_000; // 1 minute floor (mainly for tests / aggressive ops)

export const RECEIPT_ARCHIVE_WORKER_NAME = "gemini-receipt-archive";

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
  lastRun: {
    startedAt: string;
    finishedAt: string;
    durationMs: number;
    cutoffIso: string;
    sessionsScanned: number;
    rowsScanned: number;
    rowsUpdated: number;
    bodiesArchived: number;
    bytesReclaimed: number;
  } | null;
  /** Snapshot of the most recent error (or null if none). */
  lastError: {
    at: string;
    message: string;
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
  lastError: null,
};

export function getReceiptArchiveMetrics(): ReceiptArchiveMetrics {
  // Return a defensive copy so callers cannot mutate internal state.
  return {
    ...metrics,
    lifetime: { ...metrics.lifetime },
    lastRun: metrics.lastRun ? { ...metrics.lastRun } : null,
    lastError: metrics.lastError ? { ...metrics.lastError } : null,
  };
}

function recordSuccess(stats: ArchiveStats, startedAt: number, finishedAt: number): void {
  metrics.lifetime.rowsUpdated += stats.rowsUpdated;
  metrics.lifetime.bodiesArchived += stats.bodiesArchived;
  metrics.lifetime.bytesReclaimed += stats.bytesReclaimed;
  metrics.lastRun = {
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
}

function recordError(err: unknown): void {
  metrics.totalErrors += 1;
  metrics.lastError = {
    at: new Date().toISOString(),
    message: err instanceof Error ? err.message : String(err),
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
    recordSuccess(stats, startedAt, finishedAt);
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
    return stats;
  } catch (err) {
    recordError(err);
    logRoute("error", "gemini receipt-body archive run failed", {
      worker: RECEIPT_ARCHIVE_WORKER_NAME,
      error: err instanceof Error ? err.message : String(err),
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
