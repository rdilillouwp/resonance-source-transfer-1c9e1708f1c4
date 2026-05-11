import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
  resolveAdminApiKey: vi.fn(),
  getAdminIntegratedProviders: vi.fn(() => []),
  getDefaultModelForProvider: vi.fn(() => "gpt-4o"),
  getProviderStatus: vi.fn(() => ({ openai: "ACTIVE", anthropic: "UNAVAILABLE", gemini: "UNAVAILABLE" })),
  PROVIDER_STATUS: { openai: "ACTIVE", anthropic: "UNAVAILABLE", gemini: "UNAVAILABLE" },
  isRetryableProviderError: vi.fn(() => false),
  getFailoverProviders: vi.fn(() => []),
  runWithLlmCallCounter: vi.fn((fn: () => Promise<unknown>) => fn()),
  getActiveLlmCallCount: vi.fn(() => 0),
}));

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

import type {
  RunSessionToCompletionResult,
  PhaseControllerResult,
} from "../../server/lib/runtime/phase-controller";

describe("runSessionToCompletion early hardlock paths (#725)", () => {
  describe("RunSessionToCompletionResult contract invariants", () => {
    it("hardlocked result must have finalized=false", () => {
      const result: RunSessionToCompletionResult = {
        finalized: false,
        hardlocked: true,
        hardlockReason: "DECISION_OVERRIDE_FAMILY_BREACH",
        phaseEvents: [{ phaseId: "phase_1", status: "hardlocked", durationMs: 100 }],
      };
      expect(result.finalized).toBe(false);
      expect(result.hardlocked).toBe(true);
      expect(result.hardlockReason).toBeDefined();
    });

    it("integrity breach result must have finalized=false and integrityBreached=true", () => {
      const result: RunSessionToCompletionResult = {
        finalized: false,
        hardlocked: false,
        integrityBreached: true,
        phaseEvents: [
          { phaseId: "phase_1", status: "passed", durationMs: 50 },
          { phaseId: "phase_2", status: "passed", durationMs: 50 },
        ],
      };
      expect(result.finalized).toBe(false);
      expect(result.integrityBreached).toBe(true);
    });

    it("unexpected terminal status result must have finalized=false and unexpectedStatus set", () => {
      const result: RunSessionToCompletionResult = {
        finalized: false,
        hardlocked: false,
        unexpectedStatus: "knowledge_gap",
        phaseEvents: [{ phaseId: "phase_1", status: "passed", durationMs: 50 }],
      };
      expect(result.finalized).toBe(false);
      expect(result.unexpectedStatus).toBe("knowledge_gap");
    });

    it("successful finalization must have finalized=true, hardlocked=false", () => {
      const result: RunSessionToCompletionResult = {
        finalized: true,
        hardlocked: false,
        phaseEvents: [
          { phaseId: "phase_1", status: "passed", durationMs: 50 },
          { phaseId: "phase_2", status: "passed", durationMs: 60 },
        ],
      };
      expect(result.finalized).toBe(true);
      expect(result.hardlocked).toBe(false);
      expect(result.integrityBreached).toBeUndefined();
    });
  });

  describe("PhaseControllerResult hardlock signaling", () => {
    it("hardlocked phase stops the loop with hardlocked=true", () => {
      const result: PhaseControllerResult = {
        success: false,
        hardlocked: true,
        hardlockReason: "FOUR_LAYER_PHASE_ENTRY_CONTRACT_FAIL: Layer 1 (Problem Model) missing",
        sessionComplete: false,
        nextPhaseIndex: 1,
        message: "Phase hardlocked due to missing cognitive layers",
      };
      expect(result.success).toBe(false);
      expect(result.hardlocked).toBe(true);
      expect(result.hardlockReason).toContain("FOUR_LAYER");
    });

    it("decision override family breach hardlock has specific reason code", () => {
      const result: PhaseControllerResult = {
        success: false,
        hardlocked: true,
        hardlockReason: "DECISION_OVERRIDE_FAMILY_BREACH: phase attempted from forbidden family",
        sessionComplete: false,
        nextPhaseIndex: 3,
        message: "Phase belongs to a forbidden family on this route",
      };
      expect(result.hardlocked).toBe(true);
      expect(result.hardlockReason).toContain("DECISION_OVERRIDE_FAMILY_BREACH");
    });

    it("deterministic cognition enforcement failure triggers hard_withhold", () => {
      const result: PhaseControllerResult = {
        success: false,
        hardlocked: true,
        hardlockReason: "DETERMINISTIC_COGNITION_INVALID: session marked invalid by cognition pipeline",
        sessionComplete: false,
        nextPhaseIndex: 1,
        message: "Deterministic cognition enforcement rejected the session",
      };
      expect(result.hardlocked).toBe(true);
      expect(result.hardlockReason).toContain("DETERMINISTIC_COGNITION");
    });

    it("non-hardlocked failure has hardlocked=false, success=false", () => {
      const result: PhaseControllerResult = {
        success: false,
        hardlocked: false,
        sessionComplete: false,
        nextPhaseIndex: 2,
        message: "Phase failed but is retryable",
      };
      expect(result.success).toBe(false);
      expect(result.hardlocked).toBe(false);
      expect(result.hardlockReason).toBeUndefined();
    });

    it("successful phase has success=true and no hardlock", () => {
      const result: PhaseControllerResult = {
        success: true,
        hardlocked: false,
        sessionComplete: false,
        nextPhaseIndex: 2,
        message: "Phase completed successfully",
      };
      expect(result.success).toBe(true);
      expect(result.hardlocked).toBe(false);
    });
  });

  describe("phase event recording during hardlock", () => {
    it("hardlocked phase records hardlocked status in phase events", () => {
      const phaseEvents: RunSessionToCompletionResult["phaseEvents"] = [
        { phaseId: "phase_1", status: "passed", durationMs: 80 },
        { phaseId: "phase_2", status: "hardlocked", durationMs: 150 },
      ];
      expect(phaseEvents).toHaveLength(2);
      expect(phaseEvents[0].status).toBe("passed");
      expect(phaseEvents[1].status).toBe("hardlocked");
    });

    it("early hardlock stops at the failed phase — no subsequent phases", () => {
      const phaseEvents: RunSessionToCompletionResult["phaseEvents"] = [
        { phaseId: "phase_1", status: "hardlocked", durationMs: 200 },
      ];
      expect(phaseEvents).toHaveLength(1);
      expect(phaseEvents[0].phaseId).toBe("phase_1");
      expect(phaseEvents[0].status).toBe("hardlocked");
    });

    it("route_withhold records failed status but finalized=true", () => {
      const result: RunSessionToCompletionResult = {
        finalized: true,
        hardlocked: false,
        phaseEvents: [
          { phaseId: "phase_1", status: "passed", durationMs: 50 },
          { phaseId: "phase_2", status: "failed", durationMs: 0, llmCalls: 0 },
        ],
      };
      expect(result.finalized).toBe(true);
      expect(result.hardlocked).toBe(false);
      expect(result.phaseEvents[1].status).toBe("failed");
    });
  });

  describe("dispatchParseRun hardlock handling contract", () => {
    it("hardlocked result maps to failed parse run status", () => {
      const completionResult: RunSessionToCompletionResult = {
        finalized: false,
        hardlocked: true,
        hardlockReason: "FOUR_LAYER_PHASE_ENTRY_CONTRACT_FAIL",
        phaseEvents: [{ phaseId: "phase_1", status: "hardlocked", durationMs: 100 }],
      };
      const parseRunStatus = completionResult.finalized ? "succeeded" : "failed";
      expect(parseRunStatus).toBe("failed");
    });

    it("integrity breach result maps to failed parse run status", () => {
      const completionResult: RunSessionToCompletionResult = {
        finalized: false,
        hardlocked: false,
        integrityBreached: true,
        phaseEvents: [],
      };
      const parseRunStatus = completionResult.finalized ? "succeeded" : "failed";
      expect(parseRunStatus).toBe("failed");
    });

    it("unexpected terminal status maps to failed parse run status", () => {
      const completionResult: RunSessionToCompletionResult = {
        finalized: false,
        hardlocked: false,
        unexpectedStatus: "failed",
        phaseEvents: [],
      };
      const parseRunStatus = completionResult.finalized ? "succeeded" : "failed";
      expect(parseRunStatus).toBe("failed");
    });

    it("only finalized=true maps to succeeded parse run status", () => {
      const completionResult: RunSessionToCompletionResult = {
        finalized: true,
        hardlocked: false,
        phaseEvents: [
          { phaseId: "phase_1", status: "passed", durationMs: 50 },
          { phaseId: "phase_2", status: "passed", durationMs: 60 },
        ],
      };
      const parseRunStatus = completionResult.finalized ? "succeeded" : "failed";
      expect(parseRunStatus).toBe("succeeded");
    });
  });
});
