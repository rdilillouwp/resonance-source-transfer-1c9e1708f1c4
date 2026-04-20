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

const { archiveOldGeminiReceiptBodies: archiveMock, vacuumAuditLogs: vacuumMock } = await import(
  "../../server/lib/runtime/audit-logger"
) as unknown as {
  archiveOldGeminiReceiptBodies: ReturnType<typeof vi.fn>;
  vacuumAuditLogs: ReturnType<typeof vi.fn>;
};
const { registerWorker: registerWorkerMock } = await import(
  "../../server/lib/background"
) as unknown as { registerWorker: ReturnType<typeof vi.fn> };

import {
  resolveArchiveIntervalMs,
  startReceiptArchiveScheduler,
  runReceiptArchiveOnce,
  getReceiptArchiveMetrics,
  RECEIPT_ARCHIVE_WORKER_NAME,
} from "../../server/lib/runtime/receipt-archive-scheduler";

beforeEach(() => {
  archiveMock.mockReset();
  vacuumMock.mockReset();
  registerWorkerMock.mockReset();
  // Default: vacuum succeeds when invoked
  vacuumMock.mockResolvedValue({ ok: true, durationMs: 12 });
});

afterEach(() => {
  delete process.env.PROVIDER_RECEIPT_BODY_ARCHIVE_INTERVAL_MS;
  delete process.env.PROVIDER_RECEIPT_BODY_ARCHIVE_VACUUM;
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
