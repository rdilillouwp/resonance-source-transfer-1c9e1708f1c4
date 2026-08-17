/**
 * SMTP failure path (Task #764 critical path).
 *
 * When SMTP is unconfigured, every email helper must:
 *   1. Return a structured `{ sent: false, reason: "SMTP not configured" }`
 *      so the caller can record an `email_send_skipped` audit row.
 *   2. NOT throw — a missing SMTP must never block a session run.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock storage so the email service does not touch the DB even when
// resolveSessionEmail is called.
vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn().mockResolvedValue(null),
    getAccessRequests: vi.fn().mockResolvedValue([]),
    listOrganizations: vi.fn().mockResolvedValue([]),
    createAuditLogIfAbsent: vi.fn().mockResolvedValue(true),
    createAuditLog: vi.fn().mockResolvedValue(undefined),
  tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
  reclaimStaleFinalization: vi.fn(async () => 0),
  touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
  updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    },
}));

import {
  isEmailConfigured,
  sendRunStartEmail,
  sendCompletionNotification,
  sendClarificationTimeoutNotification,
} from "../../server/lib/email-service";

describe("SMTP failure path (Task #764 critical path)", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("isEmailConfigured returns false when any of SMTP_HOST/USER/PASS is missing", () => {
    expect(isEmailConfigured()).toBe(false);
    process.env.SMTP_HOST = "smtp.example.com";
    expect(isEmailConfigured()).toBe(false);
    process.env.SMTP_USER = "user";
    expect(isEmailConfigured()).toBe(false);
    process.env.SMTP_PASS = "pass";
    expect(isEmailConfigured()).toBe(true);
  });

  it("sendRunStartEmail returns { sent: false, reason } and does not throw", async () => {
    const r = await sendRunStartEmail(123, "user@example.com");
    expect(r.sent).toBe(false);
    expect(r.reason).toBe("SMTP not configured");
  });

  it("sendCompletionNotification returns { sent: false, reason } and does not throw", async () => {
    const r = await sendCompletionNotification(456, "completed", "user@example.com");
    expect(r.sent).toBe(false);
    expect(r.reason).toBe("SMTP not configured");
  });

  it("sendClarificationTimeoutNotification returns { sent: false, reason } and does not throw", async () => {
    const r = await sendClarificationTimeoutNotification(789, "What did you mean?", "user@example.com");
    expect(r.sent).toBe(false);
    expect(r.reason).toBe("SMTP not configured");
  });

  it("logs the skip in a recognisable format so audit emitters can hook in", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await sendRunStartEmail(42, "x@example.com");
      const msgs = logSpy.mock.calls.map(c => String(c[0]));
      expect(msgs.some(m => /SMTP not configured.*42/.test(m))).toBe(true);
    } finally {
      logSpy.mockRestore();
    }
  });
});
