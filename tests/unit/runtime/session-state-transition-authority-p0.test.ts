import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  persistNonDeliveryTerminalDecision: vi.fn(),
  runCanonicalPublicationForSession: vi.fn(),
}));

vi.mock("../../../server/storage", () => ({
  storage: {
    getSession: mocks.getSession,
    persistNonDeliveryTerminalDecision: mocks.persistNonDeliveryTerminalDecision,
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
    updateSessionStatus: vi.fn(),
  },
}));

vi.mock("../../../server/lib/runtime/execution-context", () => ({
  mirrorSessionStatusToSnapshot: vi.fn(),
}));

vi.mock(
  "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision",
  () => ({
    runCanonicalPublicationForSession: mocks.runCanonicalPublicationForSession,
  }),
);

import {
  degradeSession,
  hardlockSession,
  markSessionCompleted,
} from "../../../server/lib/runtime/session-state-transitions";

const committedReceipt = {
  disposition: "committed" as const,
  committed: true as const,
  sessionId: 41,
  canonicalPublicationDecisionId: "decision-41",
  selectedBodySha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  terminalCommittedAt: "2026-08-18T00:00:00.000Z",
  routeExecutionGeneration: 1,
};

const initialSession = {
  id: 41,
  status: "in_progress",
  currentPhaseIndex: 3,
  userInput: "Give me the recommendation.",
  synthesizedOutput: "RAW_SYNTH_MUST_NOT_BE_SELECTED_HERE",
  standardOutput: "RAW_STANDARD_MUST_NOT_BE_SELECTED_HERE",
  adaptiveIntelligence: {
    finalPublicAnswer: "RAW_FPA_MUST_NOT_BE_SELECTED_HERE",
  },
};

function arrangeDurableSession(durable: Record<string, unknown>) {
  mocks.getSession.mockReset();
  mocks.getSession.mockResolvedValueOnce(initialSession).mockResolvedValue(durable);
}

describe("session state transition publication authority", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockReset();
    mocks.getSession.mockResolvedValue(initialSession);
    mocks.persistNonDeliveryTerminalDecision.mockResolvedValue(committedReceipt);
  });

  it("commits non-reviewable hardlock and reports the same durable subtype", async () => {
    arrangeDurableSession({
      ...initialSession,
      status: "hardlocked",
      publicationState: "withheld",
      terminalDecisionId: committedReceipt.canonicalPublicationDecisionId,
      terminalDecisionBodySha256: committedReceipt.selectedBodySha256,
    });
    const result = await hardlockSession(41, 7, "validator failed", false);

    expect(mocks.persistNonDeliveryTerminalDecision).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 41,
        publicationState: "withheld",
        terminalClass: "hardlocked",
        currentPhaseIndex: 7,
        standardError: "validator failed",
      }),
    );
    expect(result).toEqual({
      status: "hardlocked",
      applied: true,
      disposition: "committed",
    });
  });

  it("commits reviewable hardlock as withheld and reports hardlocked_reviewable", async () => {
    arrangeDurableSession({
      ...initialSession,
      status: "hardlocked_reviewable",
      publicationState: "withheld",
      terminalDecisionId: committedReceipt.canonicalPublicationDecisionId,
      terminalDecisionBodySha256: committedReceipt.selectedBodySha256,
    });
    const result = await hardlockSession(41, 8, "human review required", true);

    expect(mocks.persistNonDeliveryTerminalDecision).toHaveBeenCalledWith(
      expect.objectContaining({
        publicationState: "withheld",
        terminalClass: "hardlocked_reviewable",
        currentPhaseIndex: 8,
      }),
    );
    expect(result).toEqual({
      status: "hardlocked_reviewable",
      applied: true,
      disposition: "committed",
    });
  });

  it("does not report hardlock success when the receipt conflicts", async () => {
    mocks.persistNonDeliveryTerminalDecision.mockResolvedValue({
      disposition: "conflict",
      committed: false,
      sessionId: 41,
      canonicalPublicationDecisionId: "loser",
      selectedBodySha256: committedReceipt.selectedBodySha256,
      conflictReason: "decision_id_mismatch",
      existingCanonicalPublicationDecisionId: "winner",
      existingSelectedBodySha256: committedReceipt.selectedBodySha256,
    });

    const result = await hardlockSession(41, 9, "lost race", false);
    expect(result.applied).toBe(false);
    expect(result.skipped).toBe(true);
    expect(result.status).toBe("failed");
  });

  it("routes clean completion through CPA without forwarding raw body candidates", async () => {
    const selectedBody = "CPA-selected advisory body";
    const selectedBodySha256 = createHash("sha256").update(selectedBody, "utf8").digest("hex");
    arrangeDurableSession({
      ...initialSession,
      status: "completed_with_errors",
      publicationState: "advisory",
      terminalDecisionId: "cpa-41",
      terminalDecisionBodySha256: selectedBodySha256,
    });
    mocks.runCanonicalPublicationForSession.mockResolvedValue({
      decision: { publicationState: "advisory", selectedBody },
      persisted: {
        sessionId: 41,
        publicationState: "advisory",
        canonicalPublicationDecisionId: "cpa-41",
      },
    });

    const result = await markSessionCompleted(41, 10);
    expect(mocks.runCanonicalPublicationForSession).toHaveBeenCalledWith(
      expect.anything(),
      41,
      { userInput: "Give me the recommendation." },
    );
    expect(mocks.persistNonDeliveryTerminalDecision).not.toHaveBeenCalled();
    expect(result.status).toBe("completed_with_errors");
    expect(result.applied).toBe(true);
  });

  it("applies the advisory ceiling inside the single CPA decision/persist pass", async () => {
    const selectedBody = "CPA-selected capped advisory body";
    const selectedBodySha256 = createHash("sha256").update(selectedBody, "utf8").digest("hex");
    arrangeDurableSession({
      ...initialSession,
      status: "completed_with_errors",
      publicationState: "advisory",
      terminalDecisionId: "cpa-advisory-41",
      terminalDecisionBodySha256: selectedBodySha256,
    });
    mocks.runCanonicalPublicationForSession.mockResolvedValue({
      decision: { publicationState: "advisory", selectedBody },
      persisted: {
        sessionId: 41,
        publicationState: "advisory",
        canonicalPublicationDecisionId: "cpa-advisory-41",
      },
    });

    const result = await degradeSession(41, 11, "certification blocked");
    expect(mocks.runCanonicalPublicationForSession).toHaveBeenCalledWith(
      expect.anything(),
      41,
      {
        userInput: "Give me the recommendation.",
        maximumPublicationState: "advisory",
        maximumPublicationReason: "certification blocked",
      },
    );
    expect(result).toEqual({
      status: "completed_with_errors",
      applied: true,
      disposition: "committed",
    });
  });

  it("fails loudly if CPA ever violates the requested advisory ceiling", async () => {
    mocks.runCanonicalPublicationForSession.mockResolvedValue({
      decision: { publicationState: "certified" },
      persisted: {
        sessionId: 41,
        publicationState: "certified",
        canonicalPublicationDecisionId: "bad-cap",
      },
    });

    await expect(degradeSession(41, 12, "must remain advisory")).rejects.toThrow(
      "exceeded the advisory ceiling",
    );
  });
});
