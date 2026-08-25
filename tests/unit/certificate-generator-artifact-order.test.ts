import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const storageMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getActivePublicationRecord: vi.fn(),
  getAuditLogs: vi.fn(),
  getSymbolExtractionsBySession: vi.fn(),
}));

vi.mock("../../server/storage", () => ({ storage: storageMocks }));

import { generateCertificate } from "../../server/lib/certificate-generator";

const SESSION_ID = 7301;
const PUBLICATION_ID = "cpd-v2-7301";
const BODY = "Exact immutable publication body; no phase artifact may replace it.";
const STALE_PHASE_OUTPUT = "STALE PHASE OUTPUT THAT MUST NEVER ENTER A CERTIFICATE";

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function positiveSession(overrides: Record<string, unknown> = {}) {
  return {
    id: SESSION_ID,
    status: "completed",
    finalStatus: "certified",
    outputStatus: "delivered",
    publicationState: "certified",
    publicationReasonCode: "CERTIFIED",
    terminalDecisionId: PUBLICATION_ID,
    terminalDecisionBodySha256: sha256(BODY),
    terminalCommittedAt: new Date("2026-08-18T12:00:00.000Z"),
    terminalCommitSource: "canonical-publication-decision",
    synthesizedOutput: "STALE SYNTHESIS",
    adaptiveIntelligence: { publicDecisionOutput: "STALE MIRROR" },
    phaseRoute: ["phase_01", "phase_24"],
    createdAt: new Date("2026-08-18T11:00:00.000Z"),
    provider: "openai",
    ...overrides,
  };
}

function publicationRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    sessionId: SESSION_ID,
    publicationId: PUBLICATION_ID,
    selectedArtifactId: "artifact:7301",
    internalBodyHash: sha256(BODY),
    renderedBody: BODY,
    renderedBodyHash: sha256(BODY),
    publicationTransforms: null,
    publicationState: "certified",
    publishedAt: new Date("2026-08-18T12:00:00.000Z"),
    publicationVersion: 1,
    isActive: true,
    createdAt: new Date("2026-08-18T12:00:00.000Z"),
    ...overrides,
  };
}

describe("IP certificate canonical publication authority", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storageMocks.getSession.mockResolvedValue(positiveSession());
    storageMocks.getActivePublicationRecord.mockResolvedValue(publicationRecord());
    storageMocks.getAuditLogs.mockResolvedValue([
      {
        id: 1,
        sessionId: SESSION_ID,
        action: "phase_passed",
        output: STALE_PHASE_OUTPUT,
        prompt: "prompt",
        details: { phaseId: "phase_24" },
        createdAt: new Date("2026-08-18T11:30:00.000Z"),
      },
    ]);
    storageMocks.getSymbolExtractionsBySession.mockResolvedValue([]);
  });

  it("renders exact publication bytes and binds the document to publication ID/hash", async () => {
    const certificate = await generateCertificate(SESSION_ID, "failed");

    expect(certificate.publicationId).toBe(PUBLICATION_ID);
    expect(certificate.publicationBodySha256).toBe(sha256(BODY));
    expect(certificate.publicationBindingHash).toMatch(/^[0-9a-f]{64}$/);
    expect(certificate.document).toContain(BODY);
    expect(certificate.document).toContain(PUBLICATION_ID);
    expect(certificate.document).toContain(sha256(BODY));
    expect(certificate.document).not.toContain(STALE_PHASE_OUTPUT);
    expect(certificate.document).not.toContain("STALE SYNTHESIS");
    expect(certificate.document).not.toContain("STALE MIRROR");
  });

  it("fails closed when the active record hash mismatches", async () => {
    storageMocks.getActivePublicationRecord.mockResolvedValueOnce(
      publicationRecord({ renderedBodyHash: sha256("different") }),
    );

    await expect(generateCertificate(SESSION_ID)).rejects.toThrow(
      /validated canonical publication.*publication_rendered_hash_mismatch/i,
    );
  });

  it("cannot turn a failed session with stale phase output into a certificate", async () => {
    storageMocks.getSession.mockResolvedValueOnce(
      positiveSession({
        status: "failed",
        finalStatus: "failed",
        outputStatus: "failed",
        publicationState: "failed",
        publicationReasonCode: "RUNTIME_FAILURE",
        terminalDecisionBodySha256: sha256(""),
      }),
    );
    storageMocks.getActivePublicationRecord.mockResolvedValueOnce(null);

    await expect(generateCertificate(SESSION_ID, "completed")).rejects.toThrow(
      /validated canonical publication.*publication_failed/i,
    );
  });
});
