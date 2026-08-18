import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const storageMocks = vi.hoisted(() => ({
  getSessionByVerificationId: vi.fn(),
  getActivePublicationRecord: vi.fn(),
  getAuditLogs: vi.fn(),
}));

vi.mock("../../server/storage", () => ({ storage: storageMocks }));

import { buildShareOgMetaForVerificationId } from "../../server/lib/share-og-tags";

const body = "The canonical committed answer explains the governing obligation and its reversal threshold in full.";
const bodySha256 = createHash("sha256").update(body, "utf8").digest("hex");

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
    terminalCommittedAt: "2026-08-18T04:00:53.000Z",
    terminalCommitSource: "canonical_publication_decision",
    isPublic: true,
    publicShowPrompt: true,
    synthesizedOutput: "STALE REJECTED SYNTHESIS MUST NEVER APPEAR",
    standardOutput: "STALE BASELINE MUST NEVER APPEAR",
    ...overrides,
  };
}

function activePublication(overrides: Record<string, unknown> = {}) {
  return {
    sessionId: 45602,
    publicationId: "publication-45602",
    renderedBody: body,
    renderedBodyHash: bodySha256,
    internalBodyHash: bodySha256,
    publicationState: "certified",
    isActive: true,
    ...overrides,
  };
}

describe("share OG canonical publication authority", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storageMocks.getAuditLogs.mockResolvedValue([
      { action: "session_input", prompt: "Which obligation dominates?" },
    ]);
  });

  it("uses only exact active publication bytes for a public preview", async () => {
    storageMocks.getSessionByVerificationId.mockResolvedValue(certifiedSession());
    storageMocks.getActivePublicationRecord.mockResolvedValue(activePublication());

    const result = await buildShareOgMetaForVerificationId("verification-45602");

    expect(result.robotsHtml).toContain("index,follow");
    expect(result.metaHtml).toContain("The canonical committed answer");
    expect(result.metaHtml).not.toContain("STALE REJECTED SYNTHESIS");
    expect(result.metaHtml).not.toContain("STALE BASELINE");
  });

  it("emits no preview bytes for withheld hardlocks even when stale synthesis remains", async () => {
    storageMocks.getSessionByVerificationId.mockResolvedValue(certifiedSession({
      status: "hardlocked",
      finalStatus: "hardlocked",
      outputStatus: "hardlocked",
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
      terminalDecisionBodySha256: createHash("sha256").update("", "utf8").digest("hex"),
    }));
    storageMocks.getActivePublicationRecord.mockResolvedValue(null);

    const result = await buildShareOgMetaForVerificationId("verification-45602");

    expect(result).toEqual({
      metaHtml: "",
      robotsHtml: '<meta name="robots" content="noindex,nofollow" />',
    });
  });

  it("fails closed when the active publication identity does not match the terminal receipt", async () => {
    storageMocks.getSessionByVerificationId.mockResolvedValue(certifiedSession());
    storageMocks.getActivePublicationRecord.mockResolvedValue(activePublication({
      publicationId: "different-publication",
    }));

    const result = await buildShareOgMetaForVerificationId("verification-45602");

    expect(result.metaHtml).toBe("");
    expect(result.robotsHtml).toContain("noindex,nofollow");
  });
});
