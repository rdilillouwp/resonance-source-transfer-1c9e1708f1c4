/**
 * tests/unit/receipt-archive-scheduler.test.ts
 *
 * Task #868 — The recurring Gemini receipt-body archival scheduler.
 * Covers: interval resolution + clamping, metrics capture on success and
 * failure, clean disabling when PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS <= 0,
 * and worker registration through the shared background registry.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  archiveOldGeminiReceiptBodies: vi.fn(),
  vacuumAuditLogs: vi.fn(),
  PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS: 30,
}));
vi.mock("../../server/lib/background", () => ({
  registerWorker: vi.fn(),
}));
vi.mock("../../server/lib/email-service", () => ({
  sendOpsAlert: vi.fn(),
}));
vi.mock("../../server/storage", () => ({
  storage: { createAuditLog: vi.fn().mockResolvedValue({}) },
  touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
  updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
}));

const { archiveOldGeminiReceiptBodies: archiveMock, vacuumAuditLogs: vacuumMock } = await import(
  "../../server/lib/runtime/audit-logger"
) as unknown as {
  archiveOldGeminiReceiptBodies: ReturnType<typeof vi.fn>;
  vacuumAuditLogs: ReturnType<typeof vi.fn>;
};
const { registerWorker: registerWorkerMock } = await import(
  "../../server/lib/background"
) as unknown as { registerWorker: ReturnType<typeof vi.fn> };
const { sendOpsAlert: sendOpsAlertMock } = await import(
  "../../server/lib/email-service"
) as unknown as { sendOpsAlert: ReturnType<typeof vi.fn> };
const { storage: storageMock } = await import(
  "../../server/storage"
) as unknown as { storage: { createAuditLog: ReturnType<typeof vi.fn> } };

import {
  resolveArchiveIntervalMs,
  resolveAlertThreshold,
  startReceiptArchiveScheduler,
  runReceiptArchiveOnce,
  getReceiptArchiveMetrics,
  RECEIPT_ARCHIVE_WORKER_NAME,
} from "../../server/lib/runtime/receipt-archive-scheduler";

beforeEach(() => {
  archiveMock.mockReset();
  vacuumMock.mockReset();
  registerWorkerMock.mockReset();
  sendOpsAlertMock.mockReset();
  sendOpsAlertMock.mockResolvedValue({ sent: true, email: "ops@example.com" });
  storageMock.createAuditLog.mockReset();
  storageMock.createAuditLog.mockResolvedValue({});
  // Default: vacuum succeeds when invoked
  vacuumMock.mockResolvedValue({ ok: true, durationMs: 12 });
});

afterEach(() => {
  delete process.env.PROVIDER_RECEIPT_BODY_ARCHIVE_INTERVAL_MS;
  delete process.env.PROVIDER_RECEIPT_BODY_ARCHIVE_VACUUM;
  delete process.env.PROVIDER_RECEIPT_BODY_ARCHIVE_ALERT_THRESHOLD;
});

describe("resolveArchiveIntervalMs", () => {
  it("defaults to 24h when unset", () => {
    expect(resolveArchiveIntervalMs(undefined)).toBe(24 * 60 * 60 * 1000);
  });

  it("uses an explicit value when valid", () => {
    expect(resolveArchiveIntervalMs("3600000")).toBe(3_600_000);
  });

  it("clamps below the safety floor to 60_000ms", () => {
    expect(resolveArchiveIntervalMs("1000")).toBe(60_000);
  });

  it("falls back to default for non-finite or non-positive values", () => {
    expect(resolveArchiveIntervalMs("not-a-number")).toBe(24 * 60 * 60 * 1000);
    expect(resolveArchiveIntervalMs("0")).toBe(24 * 60 * 60 * 1000);
    expect(resolveArchiveIntervalMs("-5")).toBe(24 * 60 * 60 * 1000);
  });
});

describe("startReceiptArchiveScheduler (#868)", () => {
  it("registers a worker with the resolved interval and the canonical name", () => {
    process.env.PROVIDER_RECEIPT_BODY_ARCHIVE_INTERVAL_MS = "120000";
    startReceiptArchiveScheduler();
    expect(registerWorkerMock).toHaveBeenCalledTimes(1);
    const opts = registerWorkerMock.mock.calls[0][0];
    expect(opts.name).toBe(RECEIPT_ARCHIVE_WORKER_NAME);
    expect(opts.intervalMs).toBe(120_000);
    expect(opts.runOnStart).toBe(false);
    const m = getReceiptArchiveMetrics();
    expect(m.enabled).toBe(true);
    expect(m.intervalMs).toBe(120_000);
    expect(m.ageDays).toBe(30);
  });
});

describe("runReceiptArchiveOnce (#868)", () => {
  it("captures stats from a successful run into the metrics surface", async () => {
    archiveMock.mockResolvedValueOnce({
      cutoffIso: "2026-03-21T00:00:00.000Z",
      sessionsScanned: 4,
      rowsScanned: 9,
      rowsUpdated: 3,
      bodiesArchived: 5,
      bytesReclaimed: 12345,
      dryRun: false,
    });
    const before = getReceiptArchiveMetrics();
    const beforeRuns = before.totalRuns;
    const beforeArchived = before.lifetime.bodiesArchived;

    const stats = await runReceiptArchiveOnce();
    expect(stats?.rowsUpdated).toBe(3);
    expect(archiveMock).toHaveBeenCalledWith({ ageDays: 30 });

    const after = getReceiptArchiveMetrics();
    expect(after.totalRuns).toBe(beforeRuns + 1);
    expect(after.lifetime.bodiesArchived).toBe(beforeArchived + 5);
    expect(after.lastRun).not.toBeNull();
    expect(after.lastRun?.rowsUpdated).toBe(3);
    expect(after.lastRun?.bodiesArchived).toBe(5);
    expect(after.lastRun?.bytesReclaimed).toBe(12345);
    expect(after.lastRun?.cutoffIso).toBe("2026-03-21T00:00:00.000Z");
  });

  it("records errors and re-throws so the worker loop can swallow them", async () => {
    const before = getReceiptArchiveMetrics();
    const beforeRuns = before.totalRuns;
    const beforeErrors = before.totalErrors;
    archiveMock.mockRejectedValueOnce(new Error("boom"));
    await expect(runReceiptArchiveOnce()).rejects.toThrow("boom");
    const after = getReceiptArchiveMetrics();
    // totalRuns counts attempts, so a failure still increments it.
    expect(after.totalRuns).toBe(beforeRuns + 1);
    expect(after.totalErrors).toBe(beforeErrors + 1);
    expect(after.lastError?.message).toBe("boom");
  });
});

describe("runReceiptArchiveOnce — recentRuns ring buffer (#878)", () => {
  it("appends successful runs newest-first and caps the buffer at 10", async () => {
    const before = getReceiptArchiveMetrics().recentRuns.length;
    for (let i = 0; i < 12; i += 1) {
      archiveMock.mockResolvedValueOnce({
        cutoffIso: `2026-04-${String(i + 1).padStart(2, "0")}T00:00:00.000Z`,
        sessionsScanned: 0,
        rowsScanned: 0,
        rowsUpdated: i, // distinct so we can verify ordering
        bodiesArchived: 0,
        bytesReclaimed: 0,
        dryRun: false,
      });
      await runReceiptArchiveOnce();
    }
    const m = getReceiptArchiveMetrics();
    // Capped at 10 even though we ran 12 (or 12 + previous-suite leftovers).
    expect(m.recentRuns.length).toBeLessThanOrEqual(10);
    expect(m.recentRuns.length).toBe(Math.min(10, before + 12));
    // Newest-first: the most recent run we pushed had rowsUpdated === 11.
    expect(m.recentRuns[0]?.rowsUpdated).toBe(11);
    // The defensive copy returned from getReceiptArchiveMetrics must not
    // share array identity with the internal buffer.
    expect(m.recentRuns).not.toBe(getReceiptArchiveMetrics().recentRuns);
  });

  it("does not record failed runs into the buffer", async () => {
    const before = getReceiptArchiveMetrics().recentRuns.length;
    archiveMock.mockRejectedValueOnce(new Error("nope"));
    await expect(runReceiptArchiveOnce()).rejects.toThrow("nope");
    const after = getReceiptArchiveMetrics();
    expect(after.recentRuns.length).toBe(before);
  });
});

describe("runReceiptArchiveOnce — vacuum follow-up (#870)", () => {
  it("invokes VACUUM after a successful run that updated >=1 row and records metrics", async () => {
    archiveMock.mockResolvedValueOnce({
      cutoffIso: "2026-04-01T00:00:00.000Z",
      sessionsScanned: 1,
      rowsScanned: 1,
      rowsUpdated: 1,
      bodiesArchived: 1,
      bytesReclaimed: 1024,
      dryRun: false,
    });
    vacuumMock.mockResolvedValueOnce({ ok: true, durationMs: 42 });
    await runReceiptArchiveOnce();
    expect(vacuumMock).toHaveBeenCalledTimes(1);
    const m = getReceiptArchiveMetrics();
    expect(m.lastVacuum?.ok).toBe(true);
    expect(m.lastVacuum?.durationMs).toBe(42);
    expect(m.lastVacuum?.skipped).toBeUndefined();
  });

  it("skips VACUUM when no rows were updated", async () => {
    archiveMock.mockResolvedValueOnce({
      cutoffIso: "2026-04-01T00:00:00.000Z",
      sessionsScanned: 0,
      rowsScanned: 0,
      rowsUpdated: 0,
      bodiesArchived: 0,
      bytesReclaimed: 0,
      dryRun: false,
    });
    await runReceiptArchiveOnce();
    expect(vacuumMock).not.toHaveBeenCalled();
    const m = getReceiptArchiveMetrics();
    expect(m.lastVacuum?.skipped).toBe("no_rows_updated");
  });

  it("skips VACUUM when PROVIDER_RECEIPT_BODY_ARCHIVE_VACUUM is disabled", async () => {
    process.env.PROVIDER_RECEIPT_BODY_ARCHIVE_VACUUM = "0";
    archiveMock.mockResolvedValueOnce({
      cutoffIso: "2026-04-01T00:00:00.000Z",
      sessionsScanned: 1,
      rowsScanned: 1,
      rowsUpdated: 1,
      bodiesArchived: 1,
      bytesReclaimed: 1024,
      dryRun: false,
    });
    await runReceiptArchiveOnce();
    expect(vacuumMock).not.toHaveBeenCalled();
    const m = getReceiptArchiveMetrics();
    expect(m.lastVacuum?.skipped).toBe("disabled");
  });

  it("records a vacuum failure but does not fail the run", async () => {
    archiveMock.mockResolvedValueOnce({
      cutoffIso: "2026-04-01T00:00:00.000Z",
      sessionsScanned: 1,
      rowsScanned: 1,
      rowsUpdated: 1,
      bodiesArchived: 1,
      bytesReclaimed: 1024,
      dryRun: false,
    });
    vacuumMock.mockResolvedValueOnce({ ok: false, durationMs: 5, error: "vacuum failed" });
    const before = getReceiptArchiveMetrics();
    const beforeErrors = before.totalErrors;
    const stats = await runReceiptArchiveOnce();
    expect(stats?.rowsUpdated).toBe(1);
    const m = getReceiptArchiveMetrics();
    expect(m.lastVacuum?.ok).toBe(false);
    expect(m.lastVacuum?.error).toBe("vacuum failed");
    // Vacuum failure must NOT increment totalErrors — the archive succeeded.
    expect(m.totalErrors).toBe(beforeErrors);
  });
});

describe("startReceiptArchiveScheduler — disabled path (#868)", () => {
  it("does not register a worker and reports a disabledReason when AGE_DAYS <= 0", async () => {
    vi.resetModules();
    vi.doMock("../../server/lib/runtime/audit-logger", () => ({
      archiveOldGeminiReceiptBodies: vi.fn(),
      vacuumAuditLogs: vi.fn(),
      PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS: 0,
    }));
    const localRegisterWorker = vi.fn();
    vi.doMock("../../server/lib/background", () => ({
      registerWorker: localRegisterWorker,
    }));
    const mod = await import("../../server/lib/runtime/receipt-archive-scheduler");
    mod.startReceiptArchiveScheduler();
    expect(localRegisterWorker).not.toHaveBeenCalled();
    const m = mod.getReceiptArchiveMetrics();
    expect(m.enabled).toBe(false);
    expect(m.disabledReason).toBe("PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS <= 0");
    expect(m.intervalMs).toBe(0);
    // runReceiptArchiveOnce is a no-op under this configuration.
    await expect(mod.runReceiptArchiveOnce()).resolves.toBeNull();
  });
});

describe("resolveAlertThreshold (#873)", () => {
  it("defaults to 3 when unset", () => {
    expect(resolveAlertThreshold(undefined)).toBe(3);
  });
  it("uses an explicit value when valid", () => {
    expect(resolveAlertThreshold("5")).toBe(5);
  });
  it("returns <=0 to indicate disabled alerting", () => {
    expect(resolveAlertThreshold("0")).toBe(0);
    expect(resolveAlertThreshold("-1")).toBe(-1);
  });
  it("falls back to default for non-finite values", () => {
    expect(resolveAlertThreshold("not-a-number")).toBe(3);
  });
});

describe("operator alerting on consecutive failures (#873)", () => {
  // Use a separate isolated module so internal counters start at zero. The
  // outer describe blocks share state across describe blocks, which would make
  // assertions about consecutiveFailures brittle.
  async function loadFreshModule(envThreshold?: string) {
    vi.resetModules();
    if (envThreshold === undefined) {
      delete process.env.PROVIDER_RECEIPT_BODY_ARCHIVE_ALERT_THRESHOLD;
    } else {
      process.env.PROVIDER_RECEIPT_BODY_ARCHIVE_ALERT_THRESHOLD = envThreshold;
    }
    vi.doMock("../../server/lib/runtime/audit-logger", () => ({
      archiveOldGeminiReceiptBodies: vi.fn(),
      vacuumAuditLogs: vi.fn().mockResolvedValue({ ok: true, durationMs: 1 }),
      PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS: 30,
    }));
    vi.doMock("../../server/lib/background", () => ({ registerWorker: vi.fn() }));
    const sendOpsAlert = vi.fn().mockResolvedValue({ sent: true, email: "ops@example.com" });
    vi.doMock("../../server/lib/email-service", () => ({ sendOpsAlert }));
    const createAuditLog = vi.fn().mockResolvedValue({});
    vi.doMock("../../server/storage", () => ({ storage: { createAuditLog } }));
    const mod = await import("../../server/lib/runtime/receipt-archive-scheduler");
    const audit = (await import("../../server/lib/runtime/audit-logger")) as unknown as {
      archiveOldGeminiReceiptBodies: ReturnType<typeof vi.fn>;
    };
    return { mod, sendOpsAlert, createAuditLog, archiveMock: audit.archiveOldGeminiReceiptBodies };
  }

  it("does NOT dispatch an alert below the configured threshold", async () => {
    const { mod, sendOpsAlert, archiveMock: am } = await loadFreshModule("3");
    am.mockRejectedValue(new Error("boom-1"));
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow();
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow();
    expect(sendOpsAlert).not.toHaveBeenCalled();
    const m = mod.getReceiptArchiveMetrics();
    expect(m.consecutiveFailures).toBe(2);
    expect(m.alertActive).toBe(false);
    expect(m.lastAlert).toBeNull();
  });

  it("dispatches exactly once when the threshold is crossed and stays armed", async () => {
    const { mod, sendOpsAlert, createAuditLog, archiveMock: am } = await loadFreshModule("3");
    am.mockRejectedValue(new Error("kaboom"));
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow();
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow();
    expect(sendOpsAlert).not.toHaveBeenCalled();
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow();
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
    const arg = sendOpsAlert.mock.calls[0][0];
    expect(arg.subject).toMatch(/3 consecutive failures/);
    expect(arg.textBody).toContain("kaboom");
    expect(arg.textBody).toContain("/api/system/status");
    // Subsequent failure ticks must NOT re-dispatch.
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow();
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow();
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
    const m = mod.getReceiptArchiveMetrics();
    expect(m.alertActive).toBe(true);
    expect(m.consecutiveFailures).toBe(5);
    expect(m.lastAlert?.kind).toBe("failure");
    expect(m.lastAlert?.dispatched).toBe(true);
    // Audit row recorded for the failure dispatch.
    const failureAudit = createAuditLog.mock.calls.find(
      (c: unknown[]) => (c[0] as { action: string }).action === "archive_alert_dispatched",
    );
    expect(failureAudit).toBeTruthy();
  });

  it("clears the alarm and dispatches a recovery notification on next success", async () => {
    const { mod, sendOpsAlert, createAuditLog, archiveMock: am } = await loadFreshModule("2");
    am.mockRejectedValueOnce(new Error("e1"));
    am.mockRejectedValueOnce(new Error("e2"));
    am.mockResolvedValueOnce({
      cutoffIso: "2026-04-20T00:00:00.000Z",
      sessionsScanned: 0,
      rowsScanned: 0,
      rowsUpdated: 0,
      bodiesArchived: 0,
      bytesReclaimed: 0,
      dryRun: false,
    });
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow();
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow();
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
    expect(sendOpsAlert.mock.calls[0][0].subject).toMatch(/failing/);
    await mod.runReceiptArchiveOnce();
    expect(sendOpsAlert).toHaveBeenCalledTimes(2);
    expect(sendOpsAlert.mock.calls[1][0].subject).toMatch(/recovered/);
    const m = mod.getReceiptArchiveMetrics();
    expect(m.alertActive).toBe(false);
    expect(m.consecutiveFailures).toBe(0);
    expect(m.lastAlert?.kind).toBe("recovery");
    const recoveryAudit = createAuditLog.mock.calls.find(
      (c: unknown[]) => (c[0] as { action: string }).action === "archive_alert_cleared",
    );
    expect(recoveryAudit).toBeTruthy();
  });

  it("treats threshold <= 0 as disabled and never dispatches", async () => {
    const { mod, sendOpsAlert, archiveMock: am } = await loadFreshModule("0");
    am.mockRejectedValue(new Error("boom"));
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow();
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow();
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow();
    expect(sendOpsAlert).not.toHaveBeenCalled();
    const m = mod.getReceiptArchiveMetrics();
    expect(m.consecutiveFailures).toBe(3);
    expect(m.alertActive).toBe(false);
  });

  it("records the skip-reason on lastAlert when SMTP/recipient is missing and leaves the alarm un-armed for retry", async () => {
    const { mod, sendOpsAlert, archiveMock: am } = await loadFreshModule("1");
    sendOpsAlert.mockResolvedValueOnce({ sent: false, reason: "SMTP not configured" });
    am.mockRejectedValueOnce(new Error("first"));
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow();
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
    const m = mod.getReceiptArchiveMetrics();
    // Critical: a failed send must NOT arm the alarm, otherwise a transient
    // SMTP outage at threshold-crossing would silence operator alerts forever.
    expect(m.alertActive).toBe(false);
    expect(m.lastAlert?.dispatched).toBe(false);
    expect(m.lastAlert?.reason).toBe("SMTP not configured");
  });

  it("retries the failure-alert dispatch on subsequent failing ticks until it succeeds", async () => {
    const { mod, sendOpsAlert, archiveMock: am } = await loadFreshModule("2");
    // Threshold = 2: send fails on the first 2 attempts (ticks 2 and 3),
    // then succeeds on tick 4 — proving the streak isn't silenced.
    sendOpsAlert
      .mockResolvedValueOnce({ sent: false, reason: "SMTP not configured" })
      .mockResolvedValueOnce({ sent: false, reason: "SMTP not configured" })
      .mockResolvedValueOnce({ sent: true, email: "ops@example.com" });
    am.mockRejectedValue(new Error("persistent"));
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow(); // tick 1: below threshold
    expect(sendOpsAlert).not.toHaveBeenCalled();
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow(); // tick 2: try, fail
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow(); // tick 3: retry, fail
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow(); // tick 4: retry, success
    expect(sendOpsAlert).toHaveBeenCalledTimes(3);
    const m = mod.getReceiptArchiveMetrics();
    expect(m.alertActive).toBe(true);
    expect(m.consecutiveFailures).toBe(4);
    expect(m.lastAlert?.dispatched).toBe(true);
    // Subsequent failing ticks must NOT re-spam now that the alarm is armed.
    await expect(mod.runReceiptArchiveOnce()).rejects.toThrow();
    expect(sendOpsAlert).toHaveBeenCalledTimes(3);
  });
});
