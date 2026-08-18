import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const storageMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getActivePublicationRecord: vi.fn(),
  getAccessRequests: vi.fn(),
  listOrganizations: vi.fn(),
  createAuditLog: vi.fn(),
}));

vi.mock("../../server/storage", () => ({ storage: storageMocks }));

import {
  classifyCompletionNotificationAuthority,
  resolveCompletionNotificationAuthority,
} from "../../server/lib/email-service";

const exactBody = "The exact committed answer used to authorize a positive completion notification and its certificate.";
const bodySha256 = createHash("sha256").update(exactBody, "utf8").digest("hex");

function certifiedSession(overrides: Record<string, unknown> = {}) {
  return {
    id: 8101,
    status: "completed",
    finalStatus: "certified",
    outputStatus: "delivered",
    publicationState: "certified",
    publicationReasonCode: "CERTIFIED",
    terminalDecisionId: "publication-8101",
    terminalDecisionBodySha256: bodySha256,
    terminalCommittedAt: new Date("2026-08-18T04:00:53.000Z"),
    terminalCommitSource: "canonical_publication_decision",
    synthesizedOutput: "STALE RETAINED ANSWER MUST NOT AUTHORIZE EMAIL SUCCESS",
    ...overrides,
  };
}

function activePublication(overrides: Record<string, unknown> = {}) {
  return {
    sessionId: 8101,
    publicationId: "publication-8101",
    renderedBody: exactBody,
    renderedBodyHash: bodySha256,
    internalBodyHash: bodySha256,
    publicationState: "certified",
    isActive: true,
    ...overrides,
  };
}

describe("completion email canonical publication authority", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("permits a positive certified label only for an exact deliverable publication", async () => {
    storageMocks.getSession.mockResolvedValue(certifiedSession());
    storageMocks.getActivePublicationRecord.mockResolvedValue(activePublication());

    const authority = await resolveCompletionNotificationAuthority(8101, "completed");
    const classification = classifyCompletionNotificationAuthority(authority);

    expect(authority.delivery).toMatchObject({
      kind: "deliverable",
      publicationId: "publication-8101",
      bodySha256,
      publicationState: "certified",
    });
    expect(classification).toMatchObject({
      isDeliverableOutcome: true,
      isSuccess: true,
      isCertifiedOutcome: true,
      isAdvisoryOutcome: false,
    });
  });

  it("suppresses all positive labels when completed-looking columns have no active publication", async () => {
    storageMocks.getSession.mockResolvedValue(certifiedSession());
    storageMocks.getActivePublicationRecord.mockResolvedValue(null);

    const authority = await resolveCompletionNotificationAuthority(8101, "completed");
    const classification = classifyCompletionNotificationAuthority(authority);

    expect(authority.delivery).toMatchObject({
      kind: "integrity_error",
      reason: "active_publication_missing",
      body: null,
    });
    expect(classification).toMatchObject({
      isDeliverableOutcome: false,
      isSuccess: false,
      isCertifiedOutcome: false,
      isAdvisoryOutcome: false,
    });
    expect(JSON.stringify(authority)).not.toContain("STALE RETAINED ANSWER");
  });

  it("classifies advisory success from the canonical advisory tuple, not the caller status", async () => {
    storageMocks.getSession.mockResolvedValue(certifiedSession({
      status: "completed_with_errors",
      finalStatus: "degraded",
      outputStatus: "degraded",
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_PARTIAL_COLLECTIVE",
    }));
    storageMocks.getActivePublicationRecord.mockResolvedValue(activePublication({
      publicationState: "advisory",
    }));

    const authority = await resolveCompletionNotificationAuthority(8101, "failed");
    const classification = classifyCompletionNotificationAuthority(authority);

    expect(authority.effectiveStatus).toBe("completed_with_errors");
    expect(classification).toMatchObject({
      isSuccess: true,
      isCertifiedOutcome: false,
      isAdvisoryOutcome: true,
      isFailedOutcome: false,
    });
  });

  it("keeps withheld outcomes negative and unbound even when stale synthesis remains", async () => {
    storageMocks.getSession.mockResolvedValue(certifiedSession({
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
    storageMocks.getActivePublicationRecord.mockResolvedValue(null);

    const authority = await resolveCompletionNotificationAuthority(8101, "completed");
    const classification = classifyCompletionNotificationAuthority(authority);

    expect(authority.delivery).toMatchObject({
      kind: "non_delivery",
      reason: "publication_withheld",
      body: null,
    });
    expect(classification).toMatchObject({
      isSuccess: false,
      isCertifiedOutcome: false,
      isAdvisoryOutcome: false,
      isWithheldOutcome: true,
    });
  });
});
