import { beforeEach, describe, expect, it, vi } from "vitest";
import { classifyCaptureError, computeCaptureIdempotencyKey } from "../../server/lib/paypal-service";

describe("legacy PayPal capture helpers", () => {
  it("keeps logical charge identities deterministic and content-addressed", () => {
    const key = computeCaptureIdempotencyKey(42, "run-abc", 1999);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(computeCaptureIdempotencyKey(42, "run-abc", 1999)).toBe(key);
    expect(computeCaptureIdempotencyKey(43, "run-abc", 1999)).not.toBe(key);
    expect(computeCaptureIdempotencyKey(42, "run-def", 1999)).not.toBe(key);
    expect(computeCaptureIdempotencyKey(42, "run-abc", 2000)).not.toBe(key);
  });

  it("retains legacy error classification for operator forensics", () => {
    expect(classifyCaptureError("ECONNRESET")).toBe("failed_retryable");
    expect(classifyCaptureError("INSTRUMENT_DECLINED")).toBe("failed_terminal");
    expect(classifyCaptureError("INSUFFICIENT_FUNDS")).toBe("failed_terminal");
  });
});

const { mockStorage, mockCaptureOrder } = vi.hoisted(() => ({
  mockStorage: {
    quarantineUnverifiablePaypalCaptureAttempts: vi.fn(),
  },
  mockCaptureOrder: vi.fn(),
}));

vi.mock("../../server/storage", () => ({ storage: mockStorage }));
vi.mock("../../server/lib/paypal-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../server/lib/paypal-service")>()),
  captureOrder: mockCaptureOrder,
}));

import { processPaypalRetries } from "../../server/lib/paypal-retry-worker";

describe("disabled automatic overage capture worker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not call PayPal when there is nothing to quarantine", async () => {
    mockStorage.quarantineUnverifiablePaypalCaptureAttempts.mockResolvedValueOnce(0);
    await processPaypalRetries();
    expect(mockCaptureOrder).not.toHaveBeenCalled();
  });

  it("drains a backlog larger than one batch without any provider call", async () => {
    mockStorage.quarantineUnverifiablePaypalCaptureAttempts
      .mockResolvedValueOnce(100)
      .mockResolvedValueOnce(100)
      .mockResolvedValueOnce(37);
    await processPaypalRetries();
    expect(mockStorage.quarantineUnverifiablePaypalCaptureAttempts).toHaveBeenCalledTimes(3);
    expect(mockCaptureOrder).not.toHaveBeenCalled();
  });

  it("uses the storage CAS quarantine instead of row-by-row overwrites", async () => {
    mockStorage.quarantineUnverifiablePaypalCaptureAttempts.mockResolvedValueOnce(1);
    await processPaypalRetries();
    expect(mockStorage.quarantineUnverifiablePaypalCaptureAttempts).toHaveBeenCalledWith(100);
    expect(mockCaptureOrder).not.toHaveBeenCalled();
  });
});
