import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicationRecord } from "@shared/schema";

const {
  getActivePublicationRecord,
  createPublicationRecord,
  writeOutputFinalizationLedger,
} = vi.hoisted(() => ({
  getActivePublicationRecord: vi.fn(),
  createPublicationRecord: vi.fn(),
  writeOutputFinalizationLedger: vi.fn(),
}));

vi.mock("../../server/storage", () => ({
  storage: {
    getActivePublicationRecord,
    createPublicationRecord,
    writeOutputFinalizationLedger,
  },
}));

import {
  publishFromSession,
  type PublicationSessionSnapshot,
} from "../../server/lib/runtime/publication";

const SESSION_ID = 52_001;
const DECISION_ID = "cpd-v2-52001-authoritative";
const BODY = "  Immutable publication bytes.\nPreserve exactly.  ";

function sha256(body: string): string {
  return createHash("sha256").update(body, "utf8").digest("hex");
}

function session(
  overrides: Partial<PublicationSessionSnapshot> = {},
): PublicationSessionSnapshot {
  return {
    id: SESSION_ID,
    status: "completed",
    finalStatus: "certified",
    outputStatus: "delivered",
    publicationState: "certified",
    publicationReasonCode: "CERTIFIED",
    terminalDecisionId: DECISION_ID,
    terminalDecisionBodySha256: sha256(BODY),
    terminalCommittedAt: new Date("2026-08-18T12:00:00.000Z"),
    terminalCommitSource: "canonical-publication-decision",
    ...overrides,
  };
}

function record(overrides: Partial<PublicationRecord> = {}): PublicationRecord {
  const body = overrides.renderedBody ?? BODY;
  const hash = sha256(body);
  return {
    id: 1,
    sessionId: SESSION_ID,
    publicationId: DECISION_ID,
    selectedArtifactId: "artifact:selected",
    internalBodyHash: hash,
    renderedBody: body,
    renderedBodyHash: hash,
    publicationTransforms: {
      selectedArtifactId: "artifact:selected",
      artifactLineage: ["artifact:source", "artifact:selected"],
      selectionReason: "highest_ranked_by_policy",
      transformations: [],
    },
    publicationState: "certified",
    publishedAt: new Date("2026-08-18T12:00:00.000Z"),
    publicationVersion: 1,
    isActive: true,
    createdAt: new Date("2026-08-18T12:00:00.000Z"),
    ...overrides,
  };
}

describe("publication read-only authority", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getActivePublicationRecord.mockResolvedValue(record());
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("returns byte-identical committed record content and benchmark payload", async () => {
    const publication = await publishFromSession(session());

    expect(publication).toEqual({
      publicationId: DECISION_ID,
      sessionId: SESSION_ID,
      answerId: "artifact:selected",
      content: BODY,
      provenance: {
        selectedArtifactId: "artifact:selected",
        artifactLineage: ["artifact:source", "artifact:selected"],
        selectionReason: "highest_ranked_by_policy",
        transformations: [],
      },
      deliveredAt: "2026-08-18T12:00:00.000Z",
      benchmarkPayload: BODY,
    });
    expect(publication?.content).toBe(BODY);
    expect(publication?.benchmarkPayload).toBe(BODY);
  });

  it("ignores caller-selected delivered content and returns only record bytes", async () => {
    const publication = await publishFromSession(
      session({
        adaptiveIntelligence: {
          terminalOutcome: { finalAnswer: "MUTABLE MIRROR BYTES" },
          finalPublicAnswer: "MUTABLE MIRROR BYTES",
        },
      }),
      "CALLER-PROJECTED BYTES",
    );

    expect(publication?.content).toBe(BODY);
    expect(JSON.stringify(publication)).not.toContain("CALLER-PROJECTED BYTES");
    expect(JSON.stringify(publication)).not.toContain("MUTABLE MIRROR BYTES");
  });

  it("returns null rather than lazily creating a missing positive publication", async () => {
    getActivePublicationRecord.mockResolvedValueOnce(null);

    const publication = await publishFromSession(
      session({ adaptiveIntelligence: { finalPublicAnswer: "UNGATED BYTES" } }),
      "UNGATED BYTES",
    );

    expect(publication).toBeNull();
    expect(createPublicationRecord).not.toHaveBeenCalled();
    expect(writeOutputFinalizationLedger).not.toHaveBeenCalled();
  });

  it.each([
    ["decision id", session({ terminalDecisionId: "cpd-v2-other" }), record()],
    ["terminal hash", session({ terminalDecisionBodySha256: sha256("other") }), record()],
    ["record hash", session(), record({ renderedBodyHash: sha256("other") })],
    ["record state", session(), record({ publicationState: "advisory" })],
    ["terminal tuple", session({ outputStatus: "degraded" }), record()],
  ] as const)("returns null on %s mismatch", async (_label, persistedSession, persistedRecord) => {
    getActivePublicationRecord.mockResolvedValueOnce(persistedRecord);

    const publication = await publishFromSession(
      persistedSession,
      "ATTEMPTED REPLACEMENT BYTES",
    );

    expect(publication).toBeNull();
    expect(createPublicationRecord).not.toHaveBeenCalled();
    expect(writeOutputFinalizationLedger).not.toHaveBeenCalled();
  });

  it.each([
    ["withheld", "knowledge_gap", "knowledge_gap", "withheld", "withheld"],
    ["failed", "failed", "failed", "failed", "failed"],
    ["hardlock", "hardlocked", "hardlocked", "hardlocked", "failed"],
  ] as const)("never resurrects stale synthesis for %s", async (
    _label,
    status,
    finalStatus,
    outputStatus,
    publicationState,
  ) => {
    getActivePublicationRecord.mockResolvedValueOnce(null);
    const persistedSession = {
      ...session({
        status,
        finalStatus,
        outputStatus,
        publicationState,
        publicationReasonCode:
          publicationState === "failed" ? "RUNTIME_FAILURE" : "WITHHELD_OTHER",
        terminalDecisionBodySha256: sha256(""),
      }),
      synthesizedOutput: "REJECTED STALE SYNTHESIS",
    };

    const publication = await publishFromSession(
      persistedSession,
      "REJECTED STALE SYNTHESIS",
    );

    expect(publication).toBeNull();
    expect(createPublicationRecord).not.toHaveBeenCalled();
    expect(writeOutputFinalizationLedger).not.toHaveBeenCalled();
  });

  it("performs one storage read and no storage write on a valid call", async () => {
    await publishFromSession(session());

    expect(getActivePublicationRecord).toHaveBeenCalledOnce();
    expect(getActivePublicationRecord).toHaveBeenCalledWith(SESSION_ID);
    expect(createPublicationRecord).not.toHaveBeenCalled();
    expect(writeOutputFinalizationLedger).not.toHaveBeenCalled();
  });
});
