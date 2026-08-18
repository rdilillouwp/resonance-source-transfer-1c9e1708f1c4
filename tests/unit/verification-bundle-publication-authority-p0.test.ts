import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const storageMocks = vi.hoisted(() => ({
  getActivePublicationRecord: vi.fn(),
}));

vi.mock("../../server/storage", () => ({ storage: storageMocks }));

import { resolveVerificationBundlePublicationAuthority } from "../../server/routers/billing";

const exactBody = "This is the exact committed publication body used only to validate the public attestation binding.";
const bodySha256 = createHash("sha256").update(exactBody, "utf8").digest("hex");

function certifiedSession(overrides: Record<string, unknown> = {}) {
  return {
    id: 7001,
    status: "completed",
    finalStatus: "certified",
    outputStatus: "delivered",
    publicationState: "certified",
    publicationReasonCode: "CERTIFIED",
    terminalDecisionId: "publication-7001",
    terminalDecisionBodySha256: bodySha256,
    terminalCommittedAt: new Date("2026-08-18T04:00:53.000Z"),
    terminalCommitSource: "canonical_publication_decision",
    synthesizedOutput: "STALE SYNTHESIS MUST NOT AUTHORIZE A BUNDLE",
    standardOutput: "STALE BASELINE MUST NOT AUTHORIZE A BUNDLE",
    ...overrides,
  } as any;
}

function activePublication(overrides: Record<string, unknown> = {}) {
  return {
    sessionId: 7001,
    publicationId: "publication-7001",
    renderedBody: exactBody,
    renderedBodyHash: bodySha256,
    internalBodyHash: bodySha256,
    publicationState: "certified",
    isActive: true,
    ...overrides,
  };
}

describe("verification bundle publication authority", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("emits a positive state only with an exact publication ID/body-hash binding", async () => {
    storageMocks.getActivePublicationRecord.mockResolvedValue(activePublication());

    const authority = await resolveVerificationBundlePublicationAuthority(certifiedSession());

    expect(authority).toEqual({
      kind: "deliverable",
      verificationStatus: "certified",
      publicationState: "certified",
      publicationId: "publication-7001",
      publicationBodySha256: bodySha256,
    });
    expect(JSON.stringify(authority)).not.toContain(exactBody);
  });

  it("converts certified-looking columns with no active publication into an integrity failure", async () => {
    storageMocks.getActivePublicationRecord.mockResolvedValue(null);

    const authority = await resolveVerificationBundlePublicationAuthority(certifiedSession());

    expect(authority).toMatchObject({
      kind: "integrity_error",
      verificationStatus: "unavailable",
      publicationState: null,
      publicationId: null,
      publicationBodySha256: null,
      reason: "active_publication_missing",
    });
    expect(JSON.stringify(authority)).not.toContain("STALE SYNTHESIS");
  });

  it("never upgrades a completed legacy row without a positive publication tuple", async () => {
    storageMocks.getActivePublicationRecord.mockResolvedValue(null);

    const authority = await resolveVerificationBundlePublicationAuthority(certifiedSession({
      publicationState: null,
      publicationReasonCode: null,
      finalStatus: null,
      outputStatus: "delivered",
      terminalDecisionId: null,
      terminalDecisionBodySha256: null,
      terminalCommittedAt: null,
      terminalCommitSource: null,
    }));

    expect(authority).toEqual({
      kind: "non_delivery",
      verificationStatus: "pending",
      publicationState: null,
      publicationId: null,
      publicationBodySha256: null,
    });
  });

  it("preserves a withheld result only as a negative, unbound attestation", async () => {
    storageMocks.getActivePublicationRecord.mockResolvedValue(null);

    const authority = await resolveVerificationBundlePublicationAuthority(certifiedSession({
      status: "hardlocked",
      finalStatus: "withheld",
      outputStatus: "withheld",
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
      terminalDecisionId: null,
      terminalDecisionBodySha256: null,
      terminalCommittedAt: null,
      terminalCommitSource: null,
    }));

    expect(authority).toEqual({
      kind: "non_delivery",
      verificationStatus: "withheld",
      publicationState: "withheld",
      publicationId: null,
      publicationBodySha256: null,
    });
  });
});
