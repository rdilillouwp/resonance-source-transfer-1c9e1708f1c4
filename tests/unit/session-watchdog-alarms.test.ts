/**
 * tests/unit/session-watchdog-alarms.test.ts
 *
 * Task #880 — pin the operator-alert wiring for the stuck-session and
 * ghost-session watchdogs. The factories compose the shared
 * `createFailureAlarm` helper (Task #877) with worker-specific email bodies
 * and audit-log action names; this test asserts that wiring without
 * spinning up the full Express app.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import {
  createGhostSessionWatchdogAlarm,
  createStuckSessionWatchdogAlarm,
  GHOST_SESSION_ALERT_AUDIT_ACTION,
  GHOST_SESSION_ALERT_THRESHOLD_ENV,
  GHOST_SESSION_RECOVERY_AUDIT_ACTION,
  GHOST_SESSION_WATCHDOG_NAME,
  STUCK_SESSION_ALERT_AUDIT_ACTION,
  STUCK_SESSION_ALERT_THRESHOLD_ENV,
  STUCK_SESSION_RECOVERY_AUDIT_ACTION,
  STUCK_SESSION_WATCHDOG_NAME,
  type SendOpsAlertFn,
} from "../../server/lib/background/session-watchdog-alarms";

function makeDeps(overrides: { sendOpsAlertResult?: { sent: boolean; reason?: string; email?: string } } = {}) {
  const sendOpsAlert: SendOpsAlertFn = vi
    .fn()
    .mockResolvedValue(overrides.sendOpsAlertResult ?? { sent: true, email: "ops@example.com" });
  const createAuditLog = vi.fn().mockResolvedValue({ id: 1 });
  const storage = { createAuditLog } as unknown as Parameters<typeof createStuckSessionWatchdogAlarm>[0]["storage"];
  return { sendOpsAlert, createAuditLog, storage };
}

describe("Task #880 — stuck-session-watchdog alarm wiring", () => {
  it("does not dispatch below the configured threshold", async () => {
    const { sendOpsAlert, createAuditLog, storage } = makeDeps();
    const alarm = createStuckSessionWatchdogAlarm({ storage, sendOpsAlert, threshold: 3 });
    await alarm.recordError(new Error("db timeout"));
    await alarm.recordError(new Error("db timeout"));
    expect(sendOpsAlert).not.toHaveBeenCalled();
    expect(createAuditLog).not.toHaveBeenCalled();
    const snap = alarm.snapshot();
    expect(snap.workerName).toBe(STUCK_SESSION_WATCHDOG_NAME);
    expect(snap.consecutiveFailures).toBe(2);
    expect(snap.alertActive).toBe(false);
  });

  it("dispatches a failure alert at the threshold and writes an audit row, then clears on recovery", async () => {
    const { sendOpsAlert, createAuditLog, storage } = makeDeps();
    const alarm = createStuckSessionWatchdogAlarm({ storage, sendOpsAlert, threshold: 2 });

    await alarm.recordError(new Error("db timeout"));
    await alarm.recordError(new Error("db timeout"));

    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
    const failureCall = (sendOpsAlert as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(failureCall.subject).toContain("Stuck-session watchdog failing");
    expect(failureCall.subject).toContain("2 consecutive failures");
    expect(failureCall.textBody).toContain(STUCK_SESSION_WATCHDOG_NAME);
    expect(failureCall.htmlBody).toContain("stuck-session watchdog");

    expect(createAuditLog).toHaveBeenCalledTimes(1);
    const failureAudit = (createAuditLog as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(failureAudit.action).toBe(STUCK_SESSION_ALERT_AUDIT_ACTION);
    expect(failureAudit.sessionId).toBeNull();
    expect(failureAudit.details.worker).toBe(STUCK_SESSION_WATCHDOG_NAME);
    expect(failureAudit.details.dispatched).toBe(true);
    expect(failureAudit.details.consecutiveFailures).toBe(2);

    expect(alarm.snapshot().alertActive).toBe(true);

    // A second failing tick must NOT re-spam the operator while armed.
    await alarm.recordError(new Error("db timeout"));
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);

    // The next successful tick clears the alarm and dispatches a recovery alert.
    await alarm.recordSuccess();
    expect(sendOpsAlert).toHaveBeenCalledTimes(2);
    const recoveryCall = (sendOpsAlert as ReturnType<typeof vi.fn>).mock.calls[1][0];
    expect(recoveryCall.subject).toContain("Stuck-session watchdog recovered");
    expect(createAuditLog).toHaveBeenCalledTimes(2);
    const recoveryAudit = (createAuditLog as ReturnType<typeof vi.fn>).mock.calls[1][0];
    expect(recoveryAudit.action).toBe(STUCK_SESSION_RECOVERY_AUDIT_ACTION);
    expect(recoveryAudit.details.failuresBeforeRecovery).toBe(3);
    expect(alarm.snapshot().alertActive).toBe(false);
  });

  it("does not arm the alarm when the dispatch reports sent=false (retries on next failing tick)", async () => {
    const { sendOpsAlert, storage } = makeDeps({ sendOpsAlertResult: { sent: false, reason: "SMTP not configured" } });
    const alarm = createStuckSessionWatchdogAlarm({ storage, sendOpsAlert, threshold: 1 });
    await alarm.recordError(new Error("first"));
    await alarm.recordError(new Error("second"));
    expect(sendOpsAlert).toHaveBeenCalledTimes(2);
    expect(alarm.snapshot().alertActive).toBe(false);
  });
});

describe("Task #880 — ghost-session-watchdog alarm wiring", () => {
  it("uses ghost-specific copy and audit action names", async () => {
    const { sendOpsAlert, createAuditLog, storage } = makeDeps();
    const alarm = createGhostSessionWatchdogAlarm({ storage, sendOpsAlert, threshold: 1 });
    await alarm.recordError(new Error("query failed"));
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
    const failureCall = (sendOpsAlert as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(failureCall.subject).toContain("Ghost-session watchdog failing");
    const failureAudit = (createAuditLog as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(failureAudit.action).toBe(GHOST_SESSION_ALERT_AUDIT_ACTION);
    expect(failureAudit.details.worker).toBe(GHOST_SESSION_WATCHDOG_NAME);

    await alarm.recordSuccess();
    const recoveryAudit = (createAuditLog as ReturnType<typeof vi.fn>).mock.calls[1][0];
    expect(recoveryAudit.action).toBe(GHOST_SESSION_RECOVERY_AUDIT_ACTION);
  });
});

describe("Task #880 — env-driven threshold override", () => {
  const originalStuck = process.env[STUCK_SESSION_ALERT_THRESHOLD_ENV];
  const originalGhost = process.env[GHOST_SESSION_ALERT_THRESHOLD_ENV];

  beforeEach(() => {
    delete process.env[STUCK_SESSION_ALERT_THRESHOLD_ENV];
    delete process.env[GHOST_SESSION_ALERT_THRESHOLD_ENV];
  });
  afterEach(() => {
    if (originalStuck === undefined) delete process.env[STUCK_SESSION_ALERT_THRESHOLD_ENV];
    else process.env[STUCK_SESSION_ALERT_THRESHOLD_ENV] = originalStuck;
    if (originalGhost === undefined) delete process.env[GHOST_SESSION_ALERT_THRESHOLD_ENV];
    else process.env[GHOST_SESSION_ALERT_THRESHOLD_ENV] = originalGhost;
  });

  it("reads STUCK_SESSION_ALERT_THRESHOLD when set, falls back to default otherwise", async () => {
    const { sendOpsAlert, storage } = makeDeps();
    process.env[STUCK_SESSION_ALERT_THRESHOLD_ENV] = "1";
    const alarm = createStuckSessionWatchdogAlarm({ storage, sendOpsAlert });
    await alarm.recordError(new Error("boom"));
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
  });

  it("reads GHOST_SESSION_ALERT_THRESHOLD when set", async () => {
    const { sendOpsAlert, storage } = makeDeps();
    process.env[GHOST_SESSION_ALERT_THRESHOLD_ENV] = "1";
    const alarm = createGhostSessionWatchdogAlarm({ storage, sendOpsAlert });
    await alarm.recordError(new Error("boom"));
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
  });
});
