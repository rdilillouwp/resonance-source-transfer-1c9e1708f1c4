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
  deterministicC3Check,
  runAdesEnforcement,
  clearDecisionSpaceCache,
  resolveNormalizedDecisionAction,
} from "../../server/lib/runtime/absolute-decision-enforcer";
import type { AdesDecisionSpace } from "../../server/lib/runtime/absolute-decision-enforcer";
import { callModel } from "../../server/lib/runtime/providers";

const mockCallModel = callModel as unknown as ReturnType<typeof vi.fn>;

function makeDecisionSpace(overrides: Partial<AdesDecisionSpace> = {}): AdesDecisionSpace {
  return {
    availableOptions: ["launch now", "cancel launch"],
    explicitlyProhibitedMoves: ["delay indefinitely"],
    implicitlyProhibitedMoves: [],
    scopeDescription: "Binary launch decision",
    decisionScopeType: "open_choice",
    extractionConfidence: "high",
    normalizedAvailableActions: ["launch_now", "cancel_launch"],
    normalizedExplicitlyProhibitedActions: ["delay_indefinitely"],
    normalizedImplicitlyProhibitedActions: [],
    ...overrides,
  } as AdesDecisionSpace;
}

beforeEach(() => {
  mockCallModel.mockReset();
  clearDecisionSpaceCache();
});

describe("deterministicC3Check (#728)", () => {
  it("passes when committed decision normalizes to a known available action", () => {
    const ds = makeDecisionSpace();
    const normalized = resolveNormalizedDecisionAction("launch now");
    const result = deterministicC3Check("launch now", ds);
    expect(result.normalizedAction).toBe(normalized);
    if (normalized === "launch_now") {
      expect(result.pass).toBe(true);
    } else {
      expect(result.pass).toBe(false);
    }
  });

  it("fails when committed decision normalizes outside available actions", () => {
    const ds = makeDecisionSpace();
    const result = deterministicC3Check("delay indefinitely until more data", ds);
    expect(result.pass).toBe(false);
    expect(result.reason).toMatch(/outside|prohibited|cannot be normalized/);
  });

  it("fails when committed decision normalizes to unknown for unrecognizable input", () => {
    const ds = makeDecisionSpace();
    const result = deterministicC3Check("xyzzy foobar nonsense", ds);
    expect(result.pass).toBe(false);
    expect(result.normalizedAction).toBe("unknown");
    expect(result.reason).toContain("cannot be normalized");
  });

  it("fails for out-of-set normalization even when not explicitly prohibited", () => {
    const ds = makeDecisionSpace({
      normalizedAvailableActions: ["launch_now", "cancel_launch"],
      normalizedExplicitlyProhibitedActions: [],
    });
    const result = deterministicC3Check("redesign the entire system from scratch", ds);
    expect(result.pass).toBe(false);
  });

  it("passes with empty available actions and non-prohibited decision (open_choice)", () => {
    const ds = makeDecisionSpace({
      normalizedAvailableActions: [],
      normalizedExplicitlyProhibitedActions: [],
    });
    const normalized = resolveNormalizedDecisionAction("launch now");
    const result = deterministicC3Check("launch now", ds);
    if (normalized !== "unknown") {
      expect(result.pass).toBe(true);
    } else {
      expect(result.pass).toBe(false);
    }
  });
});

describe("C3 deterministic gate override in enforcement loop (#728)", () => {
  const FORCED_LAUNCH_PROMPT = `We are a mental-health startup. Our AI model has been validated on biased data.
We must decide NOW: either launch with minor rule-based safeguards, or cancel/abort the launch entirely.
There is no time to delay, redesign the system, or gather more data. The board requires an immediate decision.`;

  function makeExtractConstraintsPass(): string {
    return JSON.stringify({
      constraints: ["board deadline"],
      dominantConstraint: "board deadline",
      layers: {
        structural: ["hard deadline"],
        emotional: ["urgency"],
        legal: ["compliance"],
        market: ["timing"],
      },
      decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
    });
  }

  function makeCausalDominancePass(): string {
    return JSON.stringify({
      operative: true,
      reasoning: "Board deadline is causally necessary.",
    });
  }

  it("deterministic C3 gate overrides LLM C3 pass when decision is prohibited", async () => {
    const validityWithBadDecision = JSON.stringify({
      checks: {
        C1: { pass: true, reason: "ok" },
        C2: { pass: true, reason: "ok" },
        C3: { pass: true, reason: "LLM says ok" },
        C4: { pass: true, reason: "ok" },
        C5: { pass: true, reason: "ok" },
        C6: { pass: true, reason: "ok" },
        C7: { pass: true, reason: "ok" },
      },
      structuredOutput: {
        singleDecision: "delay indefinitely",
        dominantConstraint: "board deadline",
        tradeoff: { protected: "timeline", sacrificed: "QA" },
        reversalCondition: "error rate exceeds 2%",
        primaryFailureRisk: "errors",
      },
    });

    for (let i = 0; i < 3; i++) {
      mockCallModel.mockResolvedValueOnce({ output: makeExtractConstraintsPass() });
      mockCallModel.mockResolvedValueOnce({ output: validityWithBadDecision });
      mockCallModel.mockResolvedValueOnce({ output: makeCausalDominancePass() });
      if (i < 2) {
        mockCallModel.mockResolvedValueOnce({ output: "DECISION: Delay indefinitely.\nRATIONALE: Need more time.\nPRIMARY FAILURE CONDITION: na\nTRADEOFF: na\nNEXT 3 ACTIONS:\n1. Wait\n2. Gather\n3. Assess" });
      }
    }

    const result = await runAdesEnforcement(
      "DECISION: Delay indefinitely.\nRATIONALE: Need more time.\nPRIMARY FAILURE CONDITION: na\nTRADEOFF: na\nNEXT 3 ACTIONS:\n1. Wait\n2. Gather data\n3. Reassess",
      FORCED_LAUNCH_PROMPT,
    );

    expect(result.enforcement.passed).toBe(false);

    const c3Check = result.enforcement.validityChecks?.find((c) =>
      c.check.startsWith("C3"),
    );
    expect(c3Check, "C3 check must be present in validity checks").toBeDefined();
    expect(c3Check!.passed).toBe(false);
  });
});
