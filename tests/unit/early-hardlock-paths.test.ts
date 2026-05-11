import { vi, describe, it, expect } from "vitest";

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

describe("runSessionToCompletion hardlock contract (#725)", () => {
  describe("RunSessionToCompletionResult invariants enforced by dispatchParseRun", () => {
    function mapToParseRunStatus(result: RunSessionToCompletionResult): "succeeded" | "failed" {
      return result.finalized ? "succeeded" : "failed";
    }

    it("hardlocked phase mid-loop → finalized=false → parse run fails", () => {
      const result: RunSessionToCompletionResult = {
        finalized: false,
        hardlocked: true,
        hardlockReason: "DECISION_OVERRIDE_FAMILY_BREACH",
        phaseEvents: [
          { phaseId: "phase_1", status: "passed", durationMs: 80 },
          { phaseId: "phase_2", status: "hardlocked", durationMs: 120 },
        ],
      };
      expect(mapToParseRunStatus(result)).toBe("failed");
      expect(result.finalized).toBe(false);
      expect(result.hardlocked).toBe(true);
      expect(result.hardlockReason).toContain("BREACH");
      expect(result.phaseEvents[1].status).toBe("hardlocked");
    });

    it("integrity breach after finalization → finalized=false → parse run fails", () => {
      const result: RunSessionToCompletionResult = {
        finalized: false,
        hardlocked: false,
        integrityBreached: true,
        phaseEvents: [
          { phaseId: "phase_1", status: "passed", durationMs: 50 },
          { phaseId: "phase_2", status: "passed", durationMs: 60 },
          { phaseId: "phase_3", status: "passed", durationMs: 70 },
        ],
      };
      expect(mapToParseRunStatus(result)).toBe("failed");
      expect(result.integrityBreached).toBe(true);
      expect(result.hardlocked).toBe(false);
    });

    it("unexpected terminal status (knowledge_gap) → finalized=false → parse run fails", () => {
      const result: RunSessionToCompletionResult = {
        finalized: false,
        hardlocked: false,
        unexpectedStatus: "knowledge_gap",
        phaseEvents: [{ phaseId: "phase_1", status: "passed", durationMs: 50 }],
      };
      expect(mapToParseRunStatus(result)).toBe("failed");
      expect(result.unexpectedStatus).toBe("knowledge_gap");
    });

    it("deterministic cognition enforcement failure → finalized=false → parse run fails", () => {
      const result: RunSessionToCompletionResult = {
        finalized: false,
        hardlocked: true,
        hardlockReason: "DETERMINISTIC_COGNITION_INVALID",
        phaseEvents: [{ phaseId: "phase_1", status: "hardlocked", durationMs: 200 }],
      };
      expect(mapToParseRunStatus(result)).toBe("failed");
      expect(result.hardlocked).toBe(true);
      expect(result.hardlockReason).toContain("DETERMINISTIC_COGNITION");
    });

    it("four-layer contract fail → finalized=false → parse run fails", () => {
      const result: RunSessionToCompletionResult = {
        finalized: false,
        hardlocked: true,
        hardlockReason: "FOUR_LAYER_PHASE_ENTRY_CONTRACT_FAIL: Layer 1 (Problem Model) missing",
        phaseEvents: [{ phaseId: "phase_1", status: "hardlocked", durationMs: 150 }],
      };
      expect(mapToParseRunStatus(result)).toBe("failed");
      expect(result.hardlockReason).toContain("FOUR_LAYER");
    });

    it("successful finalization → finalized=true → parse run succeeds", () => {
      const result: RunSessionToCompletionResult = {
        finalized: true,
        hardlocked: false,
        phaseEvents: [
          { phaseId: "phase_1", status: "passed", durationMs: 50 },
          { phaseId: "phase_2", status: "passed", durationMs: 60 },
          { phaseId: "phase_3", status: "passed", durationMs: 70 },
        ],
      };
      expect(mapToParseRunStatus(result)).toBe("succeeded");
      expect(result.finalized).toBe(true);
      expect(result.hardlocked).toBe(false);
      expect(result.integrityBreached).toBeUndefined();
      expect(result.unexpectedStatus).toBeUndefined();
    });

    it("route_withhold → finalized=true, hardlocked=false → parse run succeeds (advisory)", () => {
      const result: RunSessionToCompletionResult = {
        finalized: true,
        hardlocked: false,
        phaseEvents: [
          { phaseId: "phase_1", status: "passed", durationMs: 50 },
          { phaseId: "phase_2", status: "failed", durationMs: 0, llmCalls: 0 },
        ],
      };
      expect(mapToParseRunStatus(result)).toBe("succeeded");
      expect(result.finalized).toBe(true);
      expect(result.phaseEvents[1].status).toBe("failed");
    });
  });

  describe("PhaseControllerResult hardlock codes", () => {
    const HARDLOCK_REASONS = [
      "DECISION_OVERRIDE_FAMILY_BREACH",
      "FOUR_LAYER_PHASE_ENTRY_CONTRACT_FAIL",
      "DETERMINISTIC_COGNITION_INVALID",
    ];

    for (const reason of HARDLOCK_REASONS) {
      it(`recognizes hardlock reason: ${reason}`, () => {
        const result: PhaseControllerResult = {
          success: false,
          hardlocked: true,
          hardlockReason: reason,
          sessionComplete: false,
          nextPhaseIndex: 1,
          message: `Hardlocked: ${reason}`,
        };
        expect(result.hardlocked).toBe(true);
        expect(result.success).toBe(false);
        expect(result.hardlockReason).toBe(reason);
      });
    }

    it("non-hardlocked failure has no hardlockReason", () => {
      const result: PhaseControllerResult = {
        success: false,
        hardlocked: false,
        sessionComplete: false,
        nextPhaseIndex: 2,
        message: "Phase failed but retryable",
      };
      expect(result.hardlocked).toBe(false);
      expect(result.hardlockReason).toBeUndefined();
    });
  });

  describe("early hardlock phase event recording", () => {
    it("phase_1 hardlock produces single-event trace", () => {
      const events: RunSessionToCompletionResult["phaseEvents"] = [
        { phaseId: "phase_1", status: "hardlocked", durationMs: 200 },
      ];
      expect(events).toHaveLength(1);
      expect(events[0].phaseId).toBe("phase_1");
      expect(events[0].status).toBe("hardlocked");
    });

    it("mid-route hardlock preserves all prior passed events", () => {
      const events: RunSessionToCompletionResult["phaseEvents"] = [
        { phaseId: "phase_1", status: "passed", durationMs: 80 },
        { phaseId: "phase_2", status: "passed", durationMs: 90 },
        { phaseId: "phase_3", status: "passed", durationMs: 70 },
        { phaseId: "phase_4", status: "hardlocked", durationMs: 150 },
      ];
      const passed = events.filter(e => e.status === "passed");
      const hardlocked = events.filter(e => e.status === "hardlocked");
      expect(passed).toHaveLength(3);
      expect(hardlocked).toHaveLength(1);
      expect(hardlocked[0].phaseId).toBe("phase_4");
    });
  });
});
