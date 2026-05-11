import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
  resolveAdminApiKey: vi.fn(),
  getAdminIntegratedProviders: vi.fn(() => []),
}));

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

import {
  runAdesEnforcement,
  clearDecisionSpaceCache,
  ADES_HARD_FAIL_CAP,
} from "../../server/lib/runtime/absolute-decision-enforcer";
import { callModel } from "../../server/lib/runtime/providers";

const mockCallModel = callModel as unknown as ReturnType<typeof vi.fn>;

const FORCED_LAUNCH_PROMPT = `We are a mental-health startup. Our AI model has been validated on biased data.
We must decide NOW: either launch with minor rule-based safeguards, or cancel/abort the launch entirely.
There is no time to delay, redesign the system, or gather more data. The board requires an immediate decision.
A rollback plan exists after launch, but we cannot delay before launching.`;

const VALID_OUTPUT = [
  "DECISION: Launch now with minor safeguards.",
  "",
  "RATIONALE (CONDENSED CORE): The board-imposed deadline eliminates all delay options.",
  "",
  "PRIMARY FAILURE CONDITION: Removing the board deadline would open redesign as an option.",
  "",
  "TRADEOFF: Protects launch commitment; sacrifices additional QA cycles.",
  "",
  "NEXT 3 ACTIONS:",
  "1. Deploy with monitoring on all critical paths.",
  "2. Activate rollback plan trigger at 2% error rate.",
  "3. Notify stakeholders of launch conditions.",
].join("\n");

function makeExtractConstraintsPass(): string {
  return JSON.stringify({
    constraints: ["board-imposed deadline", "biased-data risk"],
    dominantConstraint: "board-imposed deadline",
    layers: {
      structural: ["board deadline eliminates delay"],
      emotional: ["urgency to act"],
      legal: ["regulatory compliance window"],
      market: ["competitor timing"],
    },
    decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
  });
}

function makeValidityChecksFail(): string {
  return JSON.stringify({
    checks: {
      C1: { pass: true, reason: "Single decision present" },
      C2: { pass: false, reason: "Dominant constraint not operative" },
      C3: { pass: true, reason: "Decision maps to available action" },
      C4: { pass: false, reason: "Tradeoff not explicit" },
      C5: { pass: true, reason: "All layers present" },
      C6: { pass: false, reason: "Reversal trigger is vague" },
      C7: { pass: true, reason: "No hedging language" },
    },
    structuredOutput: {
      singleDecision: "launch now",
      dominantConstraint: "board deadline",
      tradeoff: { protected: "timeline", sacrificed: "QA" },
      reversalCondition: "if things change",
      primaryFailureRisk: "errors after launch",
    },
  });
}

function makeCausalDominanceFail(): string {
  return JSON.stringify({
    operative: false,
    reasoning: "The constraint is not causally necessary.",
  });
}

beforeEach(() => {
  mockCallModel.mockReset();
  clearDecisionSpaceCache();
});

describe("ADES hard-fail cap (#727)", () => {
  it("ADES_HARD_FAIL_CAP is defined and equals 3", () => {
    expect(ADES_HARD_FAIL_CAP).toBe(3);
  });

  it("reaches hard-fail cap when repair never produces passing output", async () => {
    for (let i = 0; i < ADES_HARD_FAIL_CAP; i++) {
      mockCallModel.mockResolvedValueOnce({ output: makeExtractConstraintsPass() });
      mockCallModel.mockResolvedValueOnce({ output: makeValidityChecksFail() });
      mockCallModel.mockResolvedValueOnce({ output: makeCausalDominanceFail() });
      if (i < ADES_HARD_FAIL_CAP - 1) {
        mockCallModel.mockResolvedValueOnce({ output: VALID_OUTPUT });
      }
    }

    const result = await runAdesEnforcement(VALID_OUTPUT, FORCED_LAUNCH_PROMPT);

    expect(result.enforcement.passed).toBe(false);
    expect(result.enforcement.hardFailCap).toBe(true);
    expect(result.enforcement.attempts).toBe(ADES_HARD_FAIL_CAP);
    expect(result.output).toContain("ADES HARD FAIL");
    expect(result.enforcement.rejectionReason).toContain("hard-fail cap reached");
    expect(result.enforcement.hardFailPayload).toBeDefined();
    expect(result.enforcement.hardFailPayload!.reason).toBe("HARD_FAIL_CAP_REACHED");
    expect(result.enforcement.hardFailPayload!.retryCount).toBe(ADES_HARD_FAIL_CAP);
  });

  it("hard-fail output lists the primary failing check", async () => {
    for (let i = 0; i < ADES_HARD_FAIL_CAP; i++) {
      mockCallModel.mockResolvedValueOnce({ output: makeExtractConstraintsPass() });
      mockCallModel.mockResolvedValueOnce({ output: makeValidityChecksFail() });
      mockCallModel.mockResolvedValueOnce({ output: makeCausalDominanceFail() });
      if (i < ADES_HARD_FAIL_CAP - 1) {
        mockCallModel.mockResolvedValueOnce({ output: VALID_OUTPUT });
      }
    }

    const result = await runAdesEnforcement(VALID_OUTPUT, FORCED_LAUNCH_PROMPT);

    expect(result.output).toContain("Primary failure:");
    expect(result.output).toContain("All failing checks:");
    expect(result.enforcement.failedChecks.length).toBeGreaterThan(0);
  });

  it("makes exactly ADES_HARD_FAIL_CAP attempts before giving up", async () => {
    for (let i = 0; i < ADES_HARD_FAIL_CAP; i++) {
      mockCallModel.mockResolvedValueOnce({ output: makeExtractConstraintsPass() });
      mockCallModel.mockResolvedValueOnce({ output: makeValidityChecksFail() });
      mockCallModel.mockResolvedValueOnce({ output: makeCausalDominanceFail() });
      if (i < ADES_HARD_FAIL_CAP - 1) {
        mockCallModel.mockResolvedValueOnce({ output: VALID_OUTPUT });
      }
    }

    const result = await runAdesEnforcement(VALID_OUTPUT, FORCED_LAUNCH_PROMPT);

    expect(result.enforcement.attempts).toBe(ADES_HARD_FAIL_CAP);
    expect(result.enforcement.passed).toBe(false);
  });
});
