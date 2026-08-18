import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  forceCanonicalWithheldForSession: vi.fn(),
}));

vi.mock(
  "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision",
  () => ({
    forceCanonicalWithheldForSession: mocks.forceCanonicalWithheldForSession,
  }),
);

import { terminalizeNoViableCandidate } from "../../../server/lib/runtime/no-viable-candidate-terminalizer";

describe("terminalizeNoViableCandidate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses exactly one canonical withheld writer and commits root cause atomically", async () => {
    mocks.forceCanonicalWithheldForSession.mockResolvedValue({
      persisted: true,
      decisionId: "cpd-test",
      reasonCode: "WITHHELD_EMPTY_OR_INVALID",
    });
    const createAuditLog = vi.fn().mockResolvedValue(undefined);
    const getSession = vi.fn()
      .mockResolvedValueOnce({
        id: 45242,
        status: "in_progress",
        publicationState: null,
        finalizationClaimedBy: "claim-1",
        adaptiveIntelligence: {},
      })
      .mockResolvedValueOnce({
        id: 45242,
        status: "knowledge_gap",
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
        adaptiveIntelligence: {
          terminalStateLocked: true,
          canonicalPublicationDecisionId: "cpd-test",
        },
      });
    const clearFinalizationClaim = vi.fn().mockResolvedValue(true);
    const storage = { createAuditLog, getSession, clearFinalizationClaim } as any;

    const result = await terminalizeNoViableCandidate({
      storage,
      sessionId: 45242,
      source: "test_h10",
      userInput: "test",
      degradedRequiredPhases: [{ phaseId: "phase_10", status: "empty_output" }],
      synthesisDisposition: "not_started_no_candidates",
    });

    expect(mocks.forceCanonicalWithheldForSession).toHaveBeenCalledTimes(1);
    expect(mocks.forceCanonicalWithheldForSession).toHaveBeenCalledWith(
      storage,
      45242,
      expect.objectContaining({
        reasonCode: "WITHHELD_EMPTY_OR_INVALID",
        source: "test_h10",
        synthesisDisposition: "not_started_no_candidates",
        evidenceMirror: expect.objectContaining({
          noViableCandidateDeclared: true,
          humanEvaluationRequired: true,
          synthesisAttempted: false,
          synthesisStatus: "skipped_with_reason",
          synthesisSkippedReason: "NO_VIABLE_PHASE_CANDIDATES",
        }),
      }),
    );
    expect(result).toEqual({
      publicationState: "withheld",
      reasonCode: "WITHHELD_EMPTY_OR_INVALID",
      canonicalPublicationDecisionId: "cpd-test",
      idempotent: false,
    });
    expect(getSession).toHaveBeenCalledTimes(2);
    expect(clearFinalizationClaim).toHaveBeenCalledWith(45242, "claim-1");
  });

  it("does not swallow a canonical terminal-write failure", async () => {
    mocks.forceCanonicalWithheldForSession.mockResolvedValue({
      persisted: false,
      error: "canonical writer rejected",
    });
    const storage = {
      createAuditLog: vi.fn().mockResolvedValue(undefined),
      getSession: vi.fn().mockResolvedValue({
        id: 45242,
        status: "in_progress",
        publicationState: null,
        adaptiveIntelligence: {},
      }),
    } as any;

    await expect(terminalizeNoViableCandidate({
      storage,
      sessionId: 45242,
      source: "test_h10",
    })).rejects.toThrow("canonical writer rejected");
  });


  it("fails closed when a required collective plan is missing", async () => {
    const storage = {
      createAuditLog: vi.fn().mockResolvedValue(undefined),
      getSession: vi.fn().mockResolvedValue({
        id: 45242,
        status: "in_progress",
        publicationState: null,
        adaptiveIntelligence: { collectivePlanRequired: true },
      }),
    } as any;

    await expect(terminalizeNoViableCandidate({
      storage,
      sessionId: 45242,
      source: "test_missing_plan",
    })).rejects.toThrow("requires a collective plan");
    expect(mocks.forceCanonicalWithheldForSession).not.toHaveBeenCalled();
  });

  it("is idempotent after the canonical withheld lock already exists", async () => {
    const storage = {
      createAuditLog: vi.fn().mockResolvedValue(undefined),
      getSession: vi.fn().mockResolvedValue({
        id: 45242,
        status: "knowledge_gap",
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
        adaptiveIntelligence: {
          terminalStateLocked: true,
          canonicalPublicationDecisionId: "cpd-existing",
        },
      }),
    } as any;

    const result = await terminalizeNoViableCandidate({
      storage,
      sessionId: 45242,
      source: "watchdog",
    });

    expect(mocks.forceCanonicalWithheldForSession).not.toHaveBeenCalled();
    expect(result).toEqual({
      publicationState: "withheld",
      reasonCode: "WITHHELD_EMPTY_OR_INVALID",
      canonicalPublicationDecisionId: "cpd-existing",
      idempotent: true,
    });
  });
});
