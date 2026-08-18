import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const storageMocks = vi.hoisted(() => ({
  checkAndIncrementRateLimit: vi.fn(),
  getSessionByVerificationId: vi.fn(),
  getActivePublicationRecord: vi.fn(),
  createAuditLog: vi.fn(),
  getPhaseExecutions: vi.fn(),
  getSession: vi.fn(),
  getTerminalTruthSnapshot: vi.fn(),
  getDecisionCertificateBySession: vi.fn(),
  getAuditLogs: vi.fn(),
}));

const proofMocks = vi.hoisted(() => ({
  recomputeAndVerifySessionProof: vi.fn(),
}));

vi.mock("../../server/storage", () => ({ storage: storageMocks }));
vi.mock("../../server/lib/runtime/proof/verify-proof", () => proofMocks);

import { handlePublicVerification } from "../../server/routers/verify";

const exactBody = "The immutable public answer identifies the governing obligation and a concrete reversal threshold.";
const bodySha256 = createHash("sha256").update(exactBody, "utf8").digest("hex");

function certifiedSession(overrides: Record<string, unknown> = {}) {
  return {
    id: 45602,
    status: "completed",
    finalStatus: "certified",
    outputStatus: "delivered",
    publicationState: "certified",
    publicationReasonCode: "CERTIFIED",
    terminalDecisionId: "publication-45602",
    terminalDecisionBodySha256: bodySha256,
    terminalCommittedAt: new Date("2026-08-18T04:00:53.000Z"),
    terminalCommitSource: "canonical_publication_decision",
    isPublic: true,
    adaptiveIntelligence: {},
    phaseRoute: [],
    routeProfile: "decision_ethics_tradeoff",
    provider: "openai",
    createdAt: new Date("2026-08-18T03:00:00.000Z"),
    synthesizedOutput: "STALE REJECTED SYNTHESIS MUST NEVER APPEAR",
    standardOutput: "STALE BASELINE MUST NEVER APPEAR",
    snapshotStatus: null,
    ...overrides,
  };
}

function activePublication(overrides: Record<string, unknown> = {}) {
  return {
    sessionId: 45602,
    publicationId: "publication-45602",
    renderedBody: exactBody,
    renderedBodyHash: bodySha256,
    internalBodyHash: bodySha256,
    publicationState: "certified",
    isActive: true,
    ...overrides,
  };
}

describe("public verification canonical publication authority", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storageMocks.checkAndIncrementRateLimit.mockResolvedValue({ allowed: true });
    storageMocks.createAuditLog.mockResolvedValue(undefined);
    storageMocks.getPhaseExecutions.mockResolvedValue([]);
    storageMocks.getTerminalTruthSnapshot.mockResolvedValue(null);
    storageMocks.getDecisionCertificateBySession.mockResolvedValue({ publicNarration: [] });
    storageMocks.getAuditLogs.mockResolvedValue([]);
    proofMocks.recomputeAndVerifySessionProof.mockResolvedValue({
      valid: true,
      stepCount: 0,
      failedAtStep: null,
    });
  });

  async function invoke() {
    let status = 200;
    let body: any = null;
    const response = {
      status(code: number) {
        status = code;
        return response;
      },
      json(payload: unknown) {
        body = payload;
        return response;
      },
    };
    await handlePublicVerification(
      {
        params: { verificationId: "verification-45602" },
        headers: {},
        ip: "127.0.0.1",
      } as any,
      response as any,
      vi.fn(),
    );
    return { status, body };
  }

  it("binds a positive verification to the exact active publication without returning answer bytes", async () => {
    const session = certifiedSession();
    storageMocks.getSessionByVerificationId.mockResolvedValue(session);
    storageMocks.getSession.mockResolvedValue(session);
    storageMocks.getActivePublicationRecord.mockResolvedValue(activePublication());

    const response = await invoke();

    expect(response.status).toBe(200);
    expect(response.body.publicationState).toBe("certified");
    expect(response.body.publicationId).toBe("publication-45602");
    expect(response.body.publicationBodySha256).toBe(bodySha256);
    expect(JSON.stringify(response.body)).not.toContain(exactBody);
    expect(JSON.stringify(response.body)).not.toContain("STALE REJECTED SYNTHESIS");
    expect(JSON.stringify(response.body)).not.toContain("STALE BASELINE");
  });

  it("fails closed instead of attesting certified columns when the active publication is missing", async () => {
    storageMocks.getSessionByVerificationId.mockResolvedValue(certifiedSession());
    storageMocks.getActivePublicationRecord.mockResolvedValue(null);

    const response = await invoke();

    expect(response.status).toBe(409);
    expect(response.body.verified).toBe(false);
    expect(response.body.certificationStatus).toBe("unavailable");
    expect(response.body.publicationState).toBeNull();
    expect(response.body.publicationId).toBeNull();
    expect(response.body.publicationBodySha256).toBeNull();
    expect(JSON.stringify(response.body)).not.toContain("STALE REJECTED SYNTHESIS");
  });

  it("returns only the locked withheld copy and never stale retained answer bytes", async () => {
    storageMocks.getSessionByVerificationId.mockResolvedValue(certifiedSession({
      status: "hardlocked",
      finalStatus: "withheld",
      outputStatus: "withheld",
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
      terminalDecisionId: null,
      terminalDecisionBodySha256: null,
      terminalCommittedAt: null,
      terminalCommitSource: null,
      withholdReason: "policy",
    }));
    storageMocks.getActivePublicationRecord.mockResolvedValue(null);

    const response = await invoke();

    expect(response.status).toBe(403);
    expect(response.body.publicationState).toBe("withheld");
    expect(JSON.stringify(response.body)).not.toContain("STALE REJECTED SYNTHESIS");
    expect(JSON.stringify(response.body)).not.toContain("STALE BASELINE");
  });
});
