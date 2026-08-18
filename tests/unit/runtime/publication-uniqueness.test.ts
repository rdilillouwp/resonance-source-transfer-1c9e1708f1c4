import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getActivePublicationRecord, createPublicationRecord } = vi.hoisted(() => ({
  getActivePublicationRecord: vi.fn(),
  createPublicationRecord: vi.fn(),
}));

vi.mock("../../../server/storage", () => ({
  storage: {
    getActivePublicationRecord,
    createPublicationRecord,
  },
}));

import * as publicationModule from "../../../server/lib/runtime/publication";

const BODY = "Committed once by canonical terminal persistence.";
const HASH = createHash("sha256").update(BODY, "utf8").digest("hex");
const SESSION = {
  id: 61_001,
  status: "completed",
  finalStatus: "certified",
  outputStatus: "delivered",
  publicationState: "certified",
  publicationReasonCode: "CERTIFIED",
  terminalDecisionId: "cpd-v2-61001",
  terminalDecisionBodySha256: HASH,
  terminalCommittedAt: new Date("2026-08-18T12:00:00.000Z"),
  terminalCommitSource: "canonical-publication-decision",
};
const RECORD = {
  id: 1,
  sessionId: SESSION.id,
  publicationId: SESSION.terminalDecisionId,
  selectedArtifactId: "artifact:61001",
  internalBodyHash: HASH,
  renderedBody: BODY,
  renderedBodyHash: HASH,
  publicationTransforms: null,
  publicationState: "certified",
  publishedAt: new Date("2026-08-18T12:00:00.000Z"),
  publicationVersion: 1,
  isActive: true,
  createdAt: new Date("2026-08-18T12:00:00.000Z"),
};

describe("publication writer retirement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getActivePublicationRecord.mockResolvedValue(RECORD);
  });

  it("does not export a request-time publication writer", () => {
    expect(publicationModule).not.toHaveProperty("publishAnswer");
    expect(publicationModule).not.toHaveProperty("PublicationAlreadyExistsError");
    expect(publicationModule).not.toHaveProperty("getPublication");
    expect(publicationModule).toHaveProperty("publishFromSession");
  });

  it("contains no insert, UUID, or ledger-write authority", () => {
    const source = readFileSync(
      new URL("../../../server/lib/runtime/publication.ts", import.meta.url),
      "utf8",
    );

    expect(source).not.toContain("createPublicationRecord");
    expect(source).not.toContain("randomUUID");
    expect(source).not.toContain("writeOutputFinalizationLedger");
    expect(source).not.toContain("publishAnswer");
  });

  it("concurrent readers return the same committed identity and exact bytes", async () => {
    const [first, second] = await Promise.all([
      publicationModule.publishFromSession(SESSION, "FIRST CALLER BYTES"),
      publicationModule.publishFromSession(SESSION, "SECOND CALLER BYTES"),
    ]);

    expect(first).toEqual(second);
    expect(first).toMatchObject({
      publicationId: SESSION.terminalDecisionId,
      sessionId: SESSION.id,
      content: BODY,
      benchmarkPayload: BODY,
    });
    expect(createPublicationRecord).not.toHaveBeenCalled();
  });

  it("cannot heal a missing record from caller or mirror bytes", async () => {
    getActivePublicationRecord.mockResolvedValueOnce(null);
    const result = await publicationModule.publishFromSession(
      {
        ...SESSION,
        adaptiveIntelligence: {
          terminalOutcome: { finalAnswer: "MIRROR BYTES" },
          finalPublicAnswer: "MIRROR BYTES",
        },
      },
      "CALLER BYTES",
    );

    expect(result).toBeNull();
    expect(createPublicationRecord).not.toHaveBeenCalled();
  });
});
