import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getSession,
  getActivePublicationRecord,
  updateSessionArtifactDocument,
} = vi.hoisted(() => ({
  getSession: vi.fn(),
  getActivePublicationRecord: vi.fn(),
  updateSessionArtifactDocument: vi.fn(),
}));

vi.mock("../../../server/storage", () => ({
  storage: {
    getSession,
    getActivePublicationRecord,
    updateSessionArtifactDocument,
  },
}));

vi.mock("../../../server/lib/falsifiability/capture", () => ({
  captureFalsifiabilityForRun: vi.fn(),
}));

import { buildArtifactDocumentForSession } from "../../../server/lib/runtime/output/artifact-for-session";

const BODY = [
  "Choose the reversible option while the decisive constraint remains unresolved.",
  "This preserves flexibility and limits irreversible downside.",
  "Act now by documenting the threshold and reviewing it in seven days.",
].join(" ");
const HASH = createHash("sha256").update(BODY, "utf8").digest("hex");

function positiveSession(overrides: Record<string, unknown> = {}) {
  return {
    id: 7001,
    status: "completed",
    finalStatus: "certified",
    outputStatus: "delivered",
    publicationState: "certified",
    publicationReasonCode: "CERTIFIED",
    terminalDecisionId: "decision-7001",
    terminalDecisionBodySha256: HASH,
    terminalCommittedAt: new Date("2026-08-18T00:00:00.000Z"),
    terminalCommitSource: "canonical-publication-decision",
    synthesizedOutput: "STALE SYNTHESIS MUST NEVER ENTER THE ARTIFACT",
    artifactDocument: { executiveVerdict: { conclusion: "STALE PERSISTED ARTIFACT" } },
    adaptiveIntelligence: {
      routeProfile: "decision_recommendation",
      confidenceScore: 0.8,
      bestDecisionPayload: {
        conclusion: "STALE SNAPSHOT CONCLUSION",
        rationale: "STALE SNAPSHOT RATIONALE",
        action: "STALE SNAPSHOT ACTION",
      },
      publicConclusionSentence: "STALE AI CONCLUSION",
      publicWhySentence: "STALE AI WHY",
      recommendedAction: "STALE AI ACTION",
      alternatives: ["STALE AI ALTERNATIVE"],
      verifyBeforeActing: ["STALE AI VERIFICATION"],
      assumptions: ["STALE AI ASSUMPTION"],
    },
    ...overrides,
  };
}

function activeRecord() {
  return {
    id: 1,
    sessionId: 7001,
    publicationId: "decision-7001",
    selectedArtifactId: "answer-7001",
    internalBodyHash: HASH,
    renderedBody: BODY,
    renderedBodyHash: HASH,
    publicationTransforms: null,
    publicationState: "certified",
    publishedAt: new Date("2026-08-18T00:00:00.000Z"),
    publicationVersion: 1,
    isActive: true,
    createdAt: new Date("2026-08-18T00:00:00.000Z"),
  };
}

describe("artifact public publication authority", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSession.mockResolvedValue(positiveSession());
    getActivePublicationRecord.mockResolvedValue(activeRecord());
    updateSessionArtifactDocument.mockResolvedValue(undefined);
  });

  it("rebuilds from immutable publication bytes and ignores stale synth/artifact mirrors", async () => {
    const artifact = await buildArtifactDocumentForSession(7001);
    expect(artifact).not.toBeNull();
    const serialized = JSON.stringify(artifact);
    expect(serialized).toContain("Choose the reversible option");
    expect(serialized).not.toContain("STALE SYNTHESIS");
    expect(serialized).not.toContain("STALE PERSISTED ARTIFACT");
    expect(serialized).not.toContain("STALE SNAPSHOT");
    expect(serialized).not.toContain("STALE AI");
    expect(updateSessionArtifactDocument).toHaveBeenCalledTimes(1);
  });

  it("returns no artifact when a positive row has no matching active record", async () => {
    getActivePublicationRecord.mockResolvedValue(null);
    expect(await buildArtifactDocumentForSession(7001)).toBeNull();
    expect(updateSessionArtifactDocument).not.toHaveBeenCalled();
  });

  it("returns no artifact for withheld state even when stale answer material exists", async () => {
    getSession.mockResolvedValue(positiveSession({
      status: "hardlocked",
      finalStatus: "hardlocked",
      outputStatus: "hardlocked",
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
      terminalDecisionBodySha256: createHash("sha256").update("").digest("hex"),
    }));
    getActivePublicationRecord.mockResolvedValue(null);
    expect(await buildArtifactDocumentForSession(7001)).toBeNull();
    expect(updateSessionArtifactDocument).not.toHaveBeenCalled();
  });
});
