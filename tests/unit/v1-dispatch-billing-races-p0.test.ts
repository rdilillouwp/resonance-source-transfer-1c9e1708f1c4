import { beforeEach, describe, expect, it, vi } from "vitest";

const { storage, pool, finalizeV1ParseRun } = vi.hoisted(() => ({
  storage: {
    getParseRun: vi.fn(),
    getProtocols: vi.fn(),
    createSession: vi.fn(),
    updateSessionAdaptiveIntelligenceField: vi.fn(),
    updateSessionAdaptiveIntelligence: vi.fn(),
    recordSessionInput: vi.fn(),
    createAuditLog: vi.fn(),
    persistNonDeliveryTerminalDecision: vi.fn(),
  },
  pool: {
    query: vi.fn(),
    connect: vi.fn(),
  },
  finalizeV1ParseRun: vi.fn(),
}));

vi.mock("../../server/storage", () => ({ storage }));
vi.mock("../../server/db", () => ({ pool, db: {} }));
vi.mock("../../server/lib/v1-parse-run-billing", () => ({
  buildV1CanonicalParseResult: vi.fn(),
  computeV1RequestFingerprint: vi.fn(),
  exactV1BillingReceiptMatches: vi.fn(),
  finalizeV1ParseRun,
  loadExactV1BillingReceipt: vi.fn(),
}));

import { dispatchParseRun } from "../../server/v1-routes";

const run = {
  id: 42,
  status: "running",
  orgId: 7,
  apiKeyId: 9,
  tierId: 5,
  creditsCost: 2,
  sessionId: null,
  requestFingerprintSha256: `v1:${"b".repeat(64)}`,
};

describe("V1 dispatch/refund races", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storage.getParseRun.mockResolvedValue({ ...run });
    storage.getProtocols.mockResolvedValue([{ id: 1, name: "Protocol", version: "1" }]);
    storage.createSession.mockResolvedValue({ id: 71, phaseRoute: ["phase_1"] });
    storage.updateSessionAdaptiveIntelligenceField.mockResolvedValue(undefined);
    storage.updateSessionAdaptiveIntelligence.mockResolvedValue(undefined);
    storage.recordSessionInput.mockResolvedValue(undefined);
    storage.createAuditLog.mockResolvedValue(undefined);
    storage.persistNonDeliveryTerminalDecision.mockResolvedValue({
      disposition: "committed",
      committed: true,
      sessionId: 71,
      canonicalPublicationDecisionId: "terminal-71-cleanup",
      selectedBodySha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      terminalCommittedAt: "2026-08-18T00:00:00.000Z",
      routeExecutionGeneration: 1,
    });
    finalizeV1ParseRun.mockResolvedValue(undefined);
  });

  it("a delayed dispatch cannot resurrect a stale-refunded parse run", async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });

    await dispatchParseRun(42, "input", { slug: "focused" });

    expect(pool.query).toHaveBeenCalledOnce();
    expect(String(pool.query.mock.calls[0][0])).toContain("status = 'pending'");
    expect(storage.createSession).not.toHaveBeenCalled();
    expect(finalizeV1ParseRun).not.toHaveBeenCalled();
  });

  it("links the created session before recordSessionInput can throw, then delegates exact closure/refund", async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 42 }] })
      .mockResolvedValueOnce({ rows: [{ id: 42 }] });
    storage.recordSessionInput.mockRejectedValueOnce(new Error("input receipt failed"));

    await dispatchParseRun(42, "input", { slug: "focused" });

    const linkCall = pool.query.mock.calls.find((call) => String(call[0]).includes("SET session_id = $2"));
    expect(linkCall).toBeDefined();
    expect(pool.query.mock.invocationCallOrder[1]).toBeLessThan(
      storage.recordSessionInput.mock.invocationCallOrder[0],
    );
    expect(finalizeV1ParseRun).toHaveBeenCalledWith(42, "failed", "input receipt failed");
    expect(storage.persistNonDeliveryTerminalDecision).not.toHaveBeenCalled();
  });

  it("keeps the reservation untouched when a pre-link orphan cannot be closed", async () => {
    let linkAttempts = 0;
    pool.query.mockImplementation(async (query: string) => {
      if (query.includes("status = 'pending'")) return { rows: [{ id: 42 }] };
      if (query.includes("SET session_id = $2")) {
        linkAttempts += 1;
        if (linkAttempts === 1) throw new Error("link transport failure");
        return { rows: [] };
      }
      return { rows: [] };
    });
    storage.persistNonDeliveryTerminalDecision.mockResolvedValueOnce({
      disposition: "conflict",
      committed: false,
      sessionId: 71,
      canonicalPublicationDecisionId: "terminal-71-cleanup",
      selectedBodySha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      conflictReason: "existing_decision_differs",
      existingCanonicalPublicationDecisionId: "other-decision",
      existingSelectedBodySha256: "a".repeat(64),
    });

    await dispatchParseRun(42, "input", { slug: "focused" });

    expect(storage.persistNonDeliveryTerminalDecision).toHaveBeenCalled();
    expect(finalizeV1ParseRun).not.toHaveBeenCalled();
  });
});
