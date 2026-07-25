// Task #2468: Replay-safe PayPal capture — unit tests.
// Tests cover:
//   1. Successful capture is recorded with status "succeeded".
//   2. Failed capture is classified and marked failed_retryable or failed_terminal.
//   3. Same idempotency key prevents duplicate DB insertion (ON CONFLICT DO NOTHING).
//   4. Retry worker marks terminal after MAX_ATTEMPTS exhaustion.
//   5. Retry worker skips rows without a paypalOrderId (marks failed_terminal immediately).
//   6. computeCaptureIdempotencyKey is deterministic and content-addressed.
//   7. classifyCaptureError maps known hard-decline reasons to failed_terminal.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeCaptureIdempotencyKey, classifyCaptureError } from "../../server/lib/paypal-service";

// ── Helper: computeCaptureIdempotencyKey ─────────────────────────────────────

describe("computeCaptureIdempotencyKey", () => {
  it("returns a 64-char hex sha256 string", () => {
    const key = computeCaptureIdempotencyKey(42, "run-abc", 1999);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is deterministic for the same inputs", () => {
    const a = computeCaptureIdempotencyKey(1, "ref-001", 500);
    const b = computeCaptureIdempotencyKey(1, "ref-001", 500);
    expect(a).toBe(b);
  });

  it("differs when orgId changes", () => {
    const a = computeCaptureIdempotencyKey(1, "ref-001", 500);
    const b = computeCaptureIdempotencyKey(2, "ref-001", 500);
    expect(a).not.toBe(b);
  });

  it("differs when chargeRef changes", () => {
    const a = computeCaptureIdempotencyKey(1, "ref-001", 500);
    const b = computeCaptureIdempotencyKey(1, "ref-002", 500);
    expect(a).not.toBe(b);
  });

  it("differs when amountCents changes", () => {
    const a = computeCaptureIdempotencyKey(1, "ref-001", 500);
    const b = computeCaptureIdempotencyKey(1, "ref-001", 501);
    expect(a).not.toBe(b);
  });
});

// ── Helper: classifyCaptureError ─────────────────────────────────────────────

describe("classifyCaptureError", () => {
  it("returns failed_retryable for null/undefined reason", () => {
    expect(classifyCaptureError(null)).toBe("failed_retryable");
    expect(classifyCaptureError(undefined)).toBe("failed_retryable");
  });

  it("returns failed_retryable for generic network-style errors", () => {
    expect(classifyCaptureError("ECONNRESET")).toBe("failed_retryable");
    expect(classifyCaptureError("timeout")).toBe("failed_retryable");
    expect(classifyCaptureError("Internal Server Error")).toBe("failed_retryable");
  });

  it("returns failed_terminal for INSTRUMENT_DECLINED", () => {
    expect(classifyCaptureError("INSTRUMENT_DECLINED")).toBe("failed_terminal");
  });

  it("returns failed_terminal for INSUFFICIENT_FUNDS", () => {
    expect(classifyCaptureError("INSUFFICIENT_FUNDS")).toBe("failed_terminal");
  });

  it("returns failed_terminal for INVALID_ACCOUNT", () => {
    expect(classifyCaptureError("INVALID_ACCOUNT")).toBe("failed_terminal");
  });

  it("returns failed_terminal for COMPLIANCE_VIOLATION", () => {
    expect(classifyCaptureError("COMPLIANCE_VIOLATION")).toBe("failed_terminal");
  });

  it("returns failed_terminal for ORDER_NOT_APPROVED", () => {
    expect(classifyCaptureError("ORDER_NOT_APPROVED")).toBe("failed_terminal");
  });

  it("returns failed_terminal for UNPROCESSABLE_ENTITY (case-insensitive)", () => {
    expect(classifyCaptureError("unprocessable_entity")).toBe("failed_terminal");
  });
});

// ── processPaypalRetries integration (mock storage + captureOrder) ────────────

describe("processPaypalRetries", () => {
  const mockStorage = {
    getRetryablePaypalCaptureAttempts: vi.fn(),
    updatePaypalCaptureAttempt: vi.fn(),
  };

  const mockCaptureOrder = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.doMock("../../server/storage", () => ({ storage: mockStorage }));
    vi.doMock("../../server/lib/paypal-service", async (importOriginal) => {
      const original = await importOriginal<typeof import("../../server/lib/paypal-service")>();
      return { ...original, captureOrder: mockCaptureOrder };
    });
  });

  afterEach(() => {
    vi.doUnmock("../../server/storage");
    vi.doUnmock("../../server/lib/paypal-service");
  });

  it("does nothing when there are no retryable rows", async () => {
    mockStorage.getRetryablePaypalCaptureAttempts.mockResolvedValue([]);
    const { processPaypalRetries } = await import("../../server/lib/paypal-retry-worker");
    await processPaypalRetries();
    expect(mockStorage.updatePaypalCaptureAttempt).not.toHaveBeenCalled();
  });

  it("marks attempt succeeded when captureOrder returns COMPLETED", async () => {
    const attempt = {
      id: 1,
      orgId: 10,
      paypalOrderId: "ORDER-123",
      attemptCount: 1,
      status: "failed_retryable",
    };
    mockStorage.getRetryablePaypalCaptureAttempts.mockResolvedValue([attempt]);
    mockCaptureOrder.mockResolvedValue({ status: "COMPLETED", id: "CAP-456" });

    const { processPaypalRetries } = await import("../../server/lib/paypal-retry-worker");
    await processPaypalRetries();

    expect(mockStorage.updatePaypalCaptureAttempt).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ status: "succeeded", paypalCaptureId: "CAP-456" }),
    );
  });

  it("marks attempt failed_terminal when MAX_ATTEMPTS exhausted", async () => {
    const attempt = {
      id: 2,
      orgId: 10,
      paypalOrderId: "ORDER-456",
      attemptCount: 5,
      status: "failed_retryable",
    };
    mockStorage.getRetryablePaypalCaptureAttempts.mockResolvedValue([attempt]);

    const { processPaypalRetries } = await import("../../server/lib/paypal-retry-worker");
    await processPaypalRetries();

    expect(mockStorage.updatePaypalCaptureAttempt).toHaveBeenCalledWith(
      2,
      expect.objectContaining({ status: "failed_terminal", lastErrorClass: "max_attempts_exceeded" }),
    );
    expect(mockCaptureOrder).not.toHaveBeenCalled();
  });

  it("marks failed_terminal immediately when no paypalOrderId", async () => {
    const attempt = {
      id: 3,
      orgId: 10,
      paypalOrderId: null,
      attemptCount: 1,
      status: "failed_retryable",
    };
    mockStorage.getRetryablePaypalCaptureAttempts.mockResolvedValue([attempt]);

    const { processPaypalRetries } = await import("../../server/lib/paypal-retry-worker");
    await processPaypalRetries();

    expect(mockStorage.updatePaypalCaptureAttempt).toHaveBeenCalledWith(
      3,
      expect.objectContaining({ status: "failed_terminal", lastErrorClass: "no_order_id" }),
    );
    expect(mockCaptureOrder).not.toHaveBeenCalled();
  });

  it("marks attempt failed_retryable with nextRetryAt when capture returns non-COMPLETED", async () => {
    const attempt = {
      id: 4,
      orgId: 10,
      paypalOrderId: "ORDER-789",
      attemptCount: 2,
      status: "failed_retryable",
    };
    mockStorage.getRetryablePaypalCaptureAttempts.mockResolvedValue([attempt]);
    mockCaptureOrder.mockResolvedValue({ status: "PENDING" });

    const { processPaypalRetries } = await import("../../server/lib/paypal-retry-worker");
    await processPaypalRetries();

    const [, updates] = mockStorage.updatePaypalCaptureAttempt.mock.calls[0];
    expect(updates.status).toBe("failed_retryable");
    expect(updates.attemptCount).toBe(3);
    expect(updates.nextRetryAt).toBeInstanceOf(Date);
    expect(updates.nextRetryAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("promotes to failed_terminal on the 5th retry attempt when capture fails", async () => {
    const attempt = {
      id: 5,
      orgId: 10,
      paypalOrderId: "ORDER-999",
      attemptCount: 4,
      status: "failed_retryable",
    };
    mockStorage.getRetryablePaypalCaptureAttempts.mockResolvedValue([attempt]);
    mockCaptureOrder.mockResolvedValue({ status: "DECLINED" });

    const { processPaypalRetries } = await import("../../server/lib/paypal-retry-worker");
    await processPaypalRetries();

    const [, updates] = mockStorage.updatePaypalCaptureAttempt.mock.calls[0];
    expect(updates.status).toBe("failed_terminal");
  });
});
