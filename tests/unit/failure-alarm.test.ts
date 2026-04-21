/**
 * tests/unit/failure-alarm.test.ts
 *
 * Task #877 — pin the persistent-failure alarm helper extracted from the
 * receipt-archive scheduler. Mirrors the alerting scenarios that were
 * previously covered inline by `receipt-archive-scheduler.test.ts`:
 *
 *   - below-threshold failures do not dispatch
 *   - exactly one dispatch when the threshold is crossed; no re-spam
 *   - recovery alert fires once on the next successful tick
 *   - threshold <= 0 disables alerting entirely
 *   - failed dispatch does NOT arm the alarm — retries on next failing tick
 *   - audit-event writer is invoked for both failure and recovery dispatches
 *   - audit-event throws are swallowed (best-effort)
 */
import { describe, it, expect, vi } from "vitest";

// We intentionally do NOT mock logRoute — its console output is harmless.
import { createFailureAlarm } from "../../server/lib/background/failure-alarm";

function makeAlarm(opts: {
  threshold: number;
  sendFailureResults?: Array<{ sent: boolean; reason?: string; email?: string }>;
  sendRecoveryResults?: Array<{ sent: boolean; reason?: string; email?: string }>;
  failureThrows?: boolean;
  recoveryThrows?: boolean;
  audit?: ReturnType<typeof vi.fn>;
}) {
  const sendFailureAlert = vi.fn();
  if (opts.failureThrows) {
    sendFailureAlert.mockRejectedValue(new Error("smtp down"));
  } else {
    const list = opts.sendFailureResults ?? [{ sent: true, email: "ops@example.com" }];
    list.forEach((r) => sendFailureAlert.mockResolvedValueOnce(r));
    sendFailureAlert.mockResolvedValue(list[list.length - 1] ?? { sent: true });
  }
  const sendRecoveryAlert = vi.fn();
  if (opts.recoveryThrows) {
    sendRecoveryAlert.mockRejectedValue(new Error("smtp down"));
  } else {
    const list = opts.sendRecoveryResults ?? [{ sent: true, email: "ops@example.com" }];
    list.forEach((r) => sendRecoveryAlert.mockResolvedValueOnce(r));
    sendRecoveryAlert.mockResolvedValue(list[list.length - 1] ?? { sent: true });
  }
  const audit = opts.audit ?? vi.fn().mockResolvedValue(undefined);
  const alarm = createFailureAlarm({
    workerName: "test-worker",
    threshold: opts.threshold,
    sendFailureAlert,
    sendRecoveryAlert,
    recordAuditEvent: audit,
  });
  return { alarm, sendFailureAlert, sendRecoveryAlert, audit };
}

describe("createFailureAlarm — basic state machine", () => {
  it("does not dispatch below the threshold", async () => {
    const { alarm, sendFailureAlert } = makeAlarm({ threshold: 3 });
    await alarm.recordError(new Error("e1"));
    await alarm.recordError(new Error("e2"));
    expect(sendFailureAlert).not.toHaveBeenCalled();
    const s = alarm.snapshot();
    expect(s.consecutiveFailures).toBe(2);
    expect(s.totalErrors).toBe(2);
    expect(s.alertActive).toBe(false);
    expect(s.lastAlert).toBeNull();
  });

  it("dispatches exactly once when the threshold is crossed and stays armed", async () => {
    const { alarm, sendFailureAlert, audit } = makeAlarm({ threshold: 3 });
    await alarm.recordError(new Error("a"));
    await alarm.recordError(new Error("b"));
    expect(sendFailureAlert).not.toHaveBeenCalled();
    await alarm.recordError(new Error("kaboom"));
    expect(sendFailureAlert).toHaveBeenCalledTimes(1);
    const ctx = sendFailureAlert.mock.calls[0][0];
    expect(ctx.consecutiveFailures).toBe(3);
    expect(ctx.threshold).toBe(3);
    expect(ctx.workerName).toBe("test-worker");
    expect(ctx.lastError?.message).toBe("kaboom");
    // No re-spam on subsequent failing ticks.
    await alarm.recordError(new Error("c"));
    await alarm.recordError(new Error("d"));
    expect(sendFailureAlert).toHaveBeenCalledTimes(1);
    const s = alarm.snapshot();
    expect(s.alertActive).toBe(true);
    expect(s.consecutiveFailures).toBe(5);
    expect(s.lastAlert?.kind).toBe("failure");
    expect(s.lastAlert?.dispatched).toBe(true);
    // Audit row recorded for the failure dispatch.
    expect(audit).toHaveBeenCalled();
    expect(audit.mock.calls[0][0]).toBe("failure");
  });

  it("clears the alarm and dispatches recovery on next success", async () => {
    const { alarm, sendFailureAlert, sendRecoveryAlert, audit } = makeAlarm({ threshold: 2 });
    await alarm.recordError(new Error("e1"));
    await alarm.recordError(new Error("e2"));
    expect(sendFailureAlert).toHaveBeenCalledTimes(1);
    await alarm.recordSuccess();
    expect(sendRecoveryAlert).toHaveBeenCalledTimes(1);
    const ctx = sendRecoveryAlert.mock.calls[0][0];
    expect(ctx.failuresBeforeRecovery).toBe(2);
    expect(ctx.workerName).toBe("test-worker");
    const s = alarm.snapshot();
    expect(s.alertActive).toBe(false);
    expect(s.consecutiveFailures).toBe(0);
    expect(s.lastAlert?.kind).toBe("recovery");
    // Both failure + recovery audit events recorded.
    const kinds = audit.mock.calls.map((c) => c[0]);
    expect(kinds).toContain("failure");
    expect(kinds).toContain("recovery");
  });

  it("recordSuccess on a healthy alarm does NOT dispatch a recovery alert", async () => {
    const { alarm, sendRecoveryAlert } = makeAlarm({ threshold: 3 });
    await alarm.recordSuccess();
    await alarm.recordSuccess();
    expect(sendRecoveryAlert).not.toHaveBeenCalled();
  });
});

describe("createFailureAlarm — disabled threshold", () => {
  it("never dispatches when threshold <= 0", async () => {
    const { alarm, sendFailureAlert } = makeAlarm({ threshold: 0 });
    await alarm.recordError(new Error("a"));
    await alarm.recordError(new Error("b"));
    await alarm.recordError(new Error("c"));
    expect(sendFailureAlert).not.toHaveBeenCalled();
    const s = alarm.snapshot();
    expect(s.consecutiveFailures).toBe(3);
    expect(s.alertActive).toBe(false);
  });
});

describe("createFailureAlarm — failed dispatch retry semantics", () => {
  it("does NOT arm the alarm when send fails — retries on next failing tick until success", async () => {
    const { alarm, sendFailureAlert } = makeAlarm({
      threshold: 2,
      sendFailureResults: [
        { sent: false, reason: "SMTP not configured" },
        { sent: false, reason: "SMTP not configured" },
        { sent: true, email: "ops@example.com" },
      ],
    });
    await alarm.recordError(new Error("t1")); // below threshold
    expect(sendFailureAlert).not.toHaveBeenCalled();
    await alarm.recordError(new Error("t2")); // try, fail
    await alarm.recordError(new Error("t3")); // retry, fail
    await alarm.recordError(new Error("t4")); // retry, success
    expect(sendFailureAlert).toHaveBeenCalledTimes(3);
    const s = alarm.snapshot();
    expect(s.alertActive).toBe(true);
    expect(s.lastAlert?.dispatched).toBe(true);
    // Subsequent failing tick must NOT re-spam now the alarm is armed.
    await alarm.recordError(new Error("t5"));
    expect(sendFailureAlert).toHaveBeenCalledTimes(3);
  });

  it("captures the skip reason on lastAlert when send fails", async () => {
    const { alarm } = makeAlarm({
      threshold: 1,
      sendFailureResults: [{ sent: false, reason: "SMTP not configured" }],
    });
    await alarm.recordError(new Error("first"));
    const s = alarm.snapshot();
    expect(s.alertActive).toBe(false);
    expect(s.lastAlert?.dispatched).toBe(false);
    expect(s.lastAlert?.reason).toBe("SMTP not configured");
  });

  it("treats a thrown sendFailureAlert as a failed dispatch (does not arm, retries)", async () => {
    const { alarm, sendFailureAlert } = makeAlarm({ threshold: 1, failureThrows: true });
    await alarm.recordError(new Error("boom"));
    expect(sendFailureAlert).toHaveBeenCalledTimes(1);
    const s = alarm.snapshot();
    expect(s.alertActive).toBe(false);
    expect(s.lastAlert?.dispatched).toBe(false);
    expect(s.lastAlert?.reason).toMatch(/smtp down/);
  });
});

describe("createFailureAlarm — audit-event resilience", () => {
  it("swallows audit-event throws (best-effort)", async () => {
    const audit = vi.fn().mockRejectedValue(new Error("db down"));
    const { alarm } = makeAlarm({ threshold: 1, audit });
    // The recordError itself must not reject because the audit write threw.
    await expect(alarm.recordError(new Error("k"))).resolves.toBeUndefined();
    const s = alarm.snapshot();
    expect(s.alertActive).toBe(true);
  });
});

describe("createFailureAlarm — reset()", () => {
  it("wipes all internal state", async () => {
    const { alarm } = makeAlarm({ threshold: 1 });
    await alarm.recordError(new Error("x"));
    alarm.reset();
    const s = alarm.snapshot();
    expect(s.consecutiveFailures).toBe(0);
    expect(s.totalErrors).toBe(0);
    expect(s.alertActive).toBe(false);
    expect(s.lastError).toBeNull();
    expect(s.lastAlert).toBeNull();
  });
});
