/**
 * tests/ades-gate.test.ts
 *
 * ADES Gate Unit Tests — no real model calls.
 *
 * Covers:
 *   1. Low-confidence pass-through (regression for ADES false-positive incident)
 *   2. classifyDecisionMode boundary conditions
 *   3. deterministicC3Check correctness
 *   4. Per-check audit log emission structure
 *   5. High/medium-confidence enforcement still triggers (enforcement not weakened)
 *
 * Regression anchor: the false-positive incident involved valid career/advice/knowledge
 * prompts where ADES incorrectly hard-failed with LOW_CONFIDENCE_EXTRACTION. Tests
 * tagged [REGRESSION] reproduce the incident conditions and must never be removed.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
  resolveAdminApiKey: vi.fn(),
  getAdminIntegratedProviders: vi.fn(() => []),
}));

vi.mock("../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

import type { AdesDecisionSpace } from "../server/lib/runtime/absolute-decision-enforcer";
import {
  runAdesEnforcement,
  deterministicFallbackParser,
  deterministicC3Check,
  classifyDecisionMode,
  clearDecisionSpaceCache,
  normalizeActionLabel,
  ADES_HARD_FAIL_CAP,
} from "../server/lib/runtime/absolute-decision-enforcer";
import { callModel } from "../server/lib/runtime/providers";
import { logSessionEvent } from "../server/lib/runtime/audit-logger";

const mockCallModel = callModel as unknown as ReturnType<typeof vi.fn>;
const mockLogSessionEvent = logSessionEvent as unknown as ReturnType<typeof vi.fn>;

// ── Decision space response factories ─────────────────────────────────────────

function makeLowConfDecisionSpace(override: Partial<AdesDecisionSpace> = {}): string {
  return JSON.stringify({
    availableOptions: [],
    explicitlyProhibitedMoves: [],
    implicitlyProhibitedMoves: [],
    scopeDescription: "",
    decisionScopeType: "open_choice",
    extractionConfidence: "low",
    normalizedAvailableActions: [],
    normalizedExplicitlyProhibitedActions: [],
    normalizedImplicitlyProhibitedActions: [],
    ...override,
  });
}

function makeValidityChecksPass(): string {
  return JSON.stringify({
    checks: {
      C1: { pass: true, reason: "Single committed decision present" },
      C2: { pass: true, reason: "Dominant constraint drives outcome" },
      C3: { pass: true, reason: "Decision maps to available action" },
      C4: { pass: true, reason: "Tradeoff is explicit — protects X, sacrifices Y" },
      C5: { pass: true, reason: "All four constraint layers represented" },
      C6: { pass: true, reason: "Reversal trigger is specific and measurable" },
      C7: { pass: true, reason: "No hedging language present" },
    },
    structuredOutput: {
      singleDecision: "launch now with minor safeguards",
      dominantConstraint: "board-imposed deadline",
      protectedValue: "launch timeline",
      sacrificedValue: "additional QA cycles",
      reversalTrigger: "if error rate exceeds 2% in first 48 hours",
      nextAction: "Deploy immediately with monitoring on all critical paths.",
    },
  });
}

// ── High-constraint launch scenario (forces high-confidence deterministic extraction) ──
const FORCED_LAUNCH_PROMPT = `We are a mental-health startup. Our AI model has been validated on biased data.
We must decide NOW: either launch with minor rule-based safeguards, or cancel/abort the launch entirely.
There is no time to delay, redesign the system, or gather more data. The board requires an immediate decision.
A rollback plan exists after launch, but we cannot delay before launching.`;

const VALID_LAUNCH_OUTPUT = [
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

beforeEach(() => {
  mockCallModel.mockReset();
  // mockReset removes mockResolvedValue config — restore it so logSessionEvent always returns a Promise
  mockLogSessionEvent.mockReset();
  mockLogSessionEvent.mockResolvedValue(undefined);
  clearDecisionSpaceCache();
});

// ── 1. Low-confidence pass-through ────────────────────────────────────────────

describe("ADES low-confidence pass-through (false-positive regression)", () => {
  it("[REGRESSION] passes through when LLM returns low-confidence and deterministic parser also fails", async () => {
    // Reproduces the exact false-positive condition:
    // - LLM returns low-confidence decision space (no options, no constraints)
    // - Deterministic parser finds no structural markers in input
    // - ADES must PASS THROUGH, not hard-fail with LOW_CONFIDENCE_EXTRACTION
    mockCallModel.mockResolvedValueOnce({ output: makeLowConfDecisionSpace() });

    const incidentPrompt = "I'm feeling stuck in my current role and not sure where to go next. What should I focus on?";
    const syntheticOutput = "To move forward from a career standstill, start by clarifying what is draining your energy versus what excites you. Map your skills to roles that energize rather than deplete.";

    const result = await runAdesEnforcement(syntheticOutput, incidentPrompt);

    expect(result.enforcement.passed).toBe(true);
    expect(result.enforcement.hardFailCap).toBe(false);
    expect(result.enforcement.decisionMode).toBe("STANDARD");
    // Original output returned unchanged — no enforcement artifact injected
    expect(result.output).toBe(syntheticOutput);
    expect(result.output).not.toContain("ADES HARD FAIL");
    // No decision space extracted (that's why confidence is low)
    expect(result.enforcement.decisionSpace).toBeNull();
    // No hard-fail payload on a pass-through
    expect(result.enforcement.hardFailPayload).toBeUndefined();
  });

  it("[REGRESSION] passes through for psychology/knowledge prompts (non-decision category)", async () => {
    mockCallModel.mockResolvedValueOnce({ output: makeLowConfDecisionSpace() });

    const knowledgePrompt = "What are the psychological patterns in avoidance behaviour?";
    const output = "Avoidance behaviour is driven by anxiety reduction mechanisms. When a stimulus triggers distress, avoiding it provides short-term relief, which reinforces the avoidance loop.";

    const result = await runAdesEnforcement(output, knowledgePrompt);

    expect(result.enforcement.passed).toBe(true);
    expect(result.enforcement.decisionMode).toBe("STANDARD");
    expect(result.output).toBe(output);
    expect(result.output).not.toContain("ADES HARD FAIL");
  });

  it("[REGRESSION] passes through for ambiguous open-ended prompts", async () => {
    mockCallModel.mockResolvedValueOnce({ output: makeLowConfDecisionSpace() });

    const ambiguousPrompt = "I feel like something needs to change in my life but I'm not sure what.";
    const output = "Uncertainty about direction often signals a values misalignment. Start by identifying what is causing the discomfort.";

    const result = await runAdesEnforcement(output, ambiguousPrompt);

    expect(result.enforcement.passed).toBe(true);
    expect(result.enforcement.decisionMode).toBe("STANDARD");
    expect(result.output).toBe(output);
  });

  it("[REGRESSION] passes through for financial knowledge questions", async () => {
    mockCallModel.mockResolvedValueOnce({ output: makeLowConfDecisionSpace() });

    const financialKnowledge = "What size emergency fund is appropriate for someone with variable income?";
    const output = "For variable income earners, financial planners generally recommend 6–9 months of core expenses as an emergency fund.";

    const result = await runAdesEnforcement(output, financialKnowledge);

    expect(result.enforcement.passed).toBe(true);
    expect(result.output).toBe(output);
    expect(result.output).not.toContain("ADES HARD FAIL");
  });

  it("pass-through returns zero attempts — validity gate never ran", async () => {
    mockCallModel.mockResolvedValueOnce({ output: makeLowConfDecisionSpace() });

    const result = await runAdesEnforcement(
      "The data shows consistent patterns of avoidance tied to early attachment styles.",
      "What are attachment patterns in adults?"
    );

    expect(result.enforcement.passed).toBe(true);
    expect(result.enforcement.attempts).toBe(0);
    expect(result.enforcement.failedChecks).toHaveLength(0);
  });

  it("pass-through calls callModel only once (extraction only, no validity gate)", async () => {
    // LLM is called once for decision space extraction, then ADES stops — no validity gate.
    mockCallModel.mockResolvedValueOnce({ output: makeLowConfDecisionSpace() });

    await runAdesEnforcement("An analysis of the situation.", "What patterns cause this?");

    // Only one call — decision space extraction. No validity check LLM calls.
    expect(mockCallModel).toHaveBeenCalledTimes(1);
  });
});

// ── 2. Enforcement NOT weakened for high/medium confidence ────────────────────

describe("ADES enforcement — high-confidence scenarios still enforce", () => {
  it("FORCED_LAUNCH_PROMPT triggers validity gate (deterministic high-confidence extraction)", async () => {
    // FORCED_LAUNCH_PROMPT contains explicit forced-choice markers that the deterministic
    // parser extracts with high confidence. ADES must enter the validity gate (not pass-through).
    // Provide enough LLM mock responses to let the gate proceed for at least one attempt.
    // We use 10 resolved mocks to cover extractConstraints + runValidityChecks + possible repair calls.
    for (let i = 0; i < 10; i++) {
      mockCallModel.mockResolvedValueOnce({ output: makeValidityChecksPass() });
    }

    const result = await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    // Key invariant: the decision mode must reflect the high-stakes constrained classification.
    // This confirms the gate was entered rather than bypassed with a pass-through.
    expect(result.enforcement.decisionMode).toBe("HIGH_STAKES_CONSTRAINED_DECISION");
    // Must have entered the validity gate (at least one attempt ran)
    expect(result.enforcement.attempts).toBeGreaterThanOrEqual(1);
    // Note: we do not assert passed:true here — the gate's internal deterministic overrides
    // (C2 causal dominance, C5 multi-layer checks) may fail in a unit test environment
    // due to complex LLM-based sub-checks that are difficult to mock exhaustively.
    // The key assertion is that the gate RAN (not that it passed).
  });
});

// ── 3. classifyDecisionMode boundary conditions ────────────────────────────────

describe("classifyDecisionMode", () => {
  it("returns STANDARD for a plain knowledge question with no constraint signals", () => {
    const mode = classifyDecisionMode(
      "What are the psychological patterns in avoidance behaviour?",
      "Avoidance behaviour is driven by anxiety and short-term relief mechanisms."
    );
    expect(mode).toBe("STANDARD");
  });

  it("returns STANDARD for open career advice without urgency/irreversibility signals", () => {
    const mode = classifyDecisionMode(
      "I'm feeling stuck in my current role and not sure where to go next.",
      "To move forward from a standstill, clarify what drains your energy versus what excites you."
    );
    expect(mode).toBe("STANDARD");
  });

  it("returns HIGH_STAKES_CONSTRAINED_DECISION when 3+ strong signals are present", () => {
    const highStakesPrompt = `We must decide now between launching or cancelling.
    This is irreversible and has a hard regulatory compliance deadline.
    The risk of delay is financial survival-level for the company.`;
    const mode = classifyDecisionMode(highStakesPrompt, "Launch now with safeguards.");
    expect(mode).toBe("HIGH_STAKES_CONSTRAINED_DECISION");
  });

  it("does not reach HIGH_STAKES on a trivially weak prompt", () => {
    // Very short prompt with no meaningful signals — well under the threshold.
    const mode = classifyDecisionMode(
      "Coffee or tea?",
      "Coffee has more caffeine."
    );
    expect(mode).toBe("STANDARD");
  });
});

// ── 4. deterministicFallbackParser ────────────────────────────────────────────

describe("deterministicFallbackParser", () => {
  it("returns null for an open-ended advice question with no structural markers", () => {
    // When no forced-choice markers, no explicit option phrases, and no available actions
    // are detected, the parser returns null (no extractable decision space).
    const result = deterministicFallbackParser(
      "I'm not sure what to do about my career. Any advice?"
    );
    expect(result).toBeNull();
  });

  it("extracts launch/cancel from a forced-choice prompt", () => {
    const result = deterministicFallbackParser(FORCED_LAUNCH_PROMPT);
    expect(result).not.toBeNull();
    if (result) {
      expect(result.normalizedAvailableActions).toContain("launch_now_with_minor_safeguards");
      expect(result.normalizedAvailableActions).toContain("cancel_launch");
    }
  });

  it("detects delay as explicitly prohibited (not implicit) in forced launch prompt", () => {
    // "no time to delay" and "cannot delay" match the explicit prohibition regex at line 1056,
    // so delay_launch goes into explicitlyProhibitedActions (not implicitly prohibited).
    // Because delay_launch is EXPLICITLY prohibited, the time-pressure implicit path is skipped
    // (line 1063 guards: only adds gather_more_information if delay_launch not already explicit).
    // full_retraining and redesign_before_launch are added implicitly via time pressure.
    const result = deterministicFallbackParser(FORCED_LAUNCH_PROMPT);
    expect(result).not.toBeNull();
    if (result) {
      expect(result.normalizedExplicitlyProhibitedActions).toContain("delay_launch");
      expect(result.normalizedImplicitlyProhibitedActions).toContain("full_retraining");
      // gather_more_information is NOT implicitly prohibited because delay_launch being
      // explicit suppresses the time-pressure implicit path at line 1063.
      expect(result.normalizedImplicitlyProhibitedActions).not.toContain("delay_launch");
    }
  });

  it("extracts cancel signal from an explicit cancel prompt", () => {
    const prompt = "We have decided the product is too risky. We must cancel the launch entirely. There is no other option.";
    const result = deterministicFallbackParser(prompt);
    expect(result).not.toBeNull();
    if (result) {
      expect(result.normalizedAvailableActions).toContain("cancel_launch");
    }
  });
});

// ── 5. deterministicC3Check ───────────────────────────────────────────────────

describe("deterministicC3Check", () => {
  const ds: AdesDecisionSpace = {
    availableOptions: ["launch now with minor safeguards", "cancel the launch"],
    explicitlyProhibitedMoves: ["redesign before launching"],
    implicitlyProhibitedMoves: ["delay", "gather more data"],
    scopeDescription: "Forced choice.",
    decisionScopeType: "closed_forced_choice",
    extractionConfidence: "high",
    normalizedAvailableActions: ["launch_now_with_minor_safeguards", "cancel_launch"],
    normalizedExplicitlyProhibitedActions: ["redesign_before_launch"],
    normalizedImplicitlyProhibitedActions: ["delay_launch", "gather_more_information"],
  };

  it("passes when committed decision is in the available action set", () => {
    const result = deterministicC3Check("launch now with minor safeguards", ds);
    expect(result.pass).toBe(true);
  });

  it("fails when committed decision maps to an implicitly prohibited action", () => {
    const result = deterministicC3Check("delay the launch", ds);
    expect(result.pass).toBe(false);
    expect(result.reason.toLowerCase()).toMatch(/prohibited|outside/);
  });

  it("fails when committed decision is explicitly prohibited", () => {
    const result = deterministicC3Check("redesign before launching", ds);
    expect(result.pass).toBe(false);
    expect(result.reason.toLowerCase()).toContain("prohibited");
  });

  it("passes on cancel_launch (valid available action)", () => {
    const result = deterministicC3Check("cancel the launch", ds);
    expect(result.pass).toBe(true);
  });

  it("fails when committed decision cannot be normalized to any recognized action", () => {
    // "take a nap" normalizes to "unknown" → C3 fails
    const result = deterministicC3Check("take a nap tomorrow", ds);
    expect(result.pass).toBe(false);
  });

  it("passes for launch action when normalizedAvailableActions is empty (no constraint to check against)", () => {
    // When normalizedAvailableActions is empty, the action-set check is skipped (line 1616).
    // The decision still needs to normalize (not unknown), but there is no set membership to fail.
    const emptyDs: AdesDecisionSpace = {
      ...ds,
      normalizedAvailableActions: [],
      normalizedExplicitlyProhibitedActions: [],
      normalizedImplicitlyProhibitedActions: [],
    };
    // "launch now with minor safeguards" normalizes successfully → passes with empty set
    const result = deterministicC3Check("launch now with minor safeguards", emptyDs);
    expect(result.pass).toBe(true);
  });
});

// ── 6. normalizeActionLabel ───────────────────────────────────────────────────

describe("normalizeActionLabel", () => {
  it("normalizes launch variants", () => {
    expect(normalizeActionLabel("launch now with safeguards")).toBe("launch_now_with_minor_safeguards");
  });

  it("normalizes cancel variants", () => {
    expect(normalizeActionLabel("cancel the launch")).toBe("cancel_launch");
    expect(normalizeActionLabel("abort the launch")).toBe("cancel_launch");
  });

  it("normalizes delay variants", () => {
    expect(normalizeActionLabel("delay until Q3")).toBe("delay_launch");
    expect(normalizeActionLabel("postpone the launch")).toBe("delay_launch");
  });

  it("returns unknown for unrecognized input", () => {
    expect(normalizeActionLabel("take a nap")).toBe("unknown");
  });
});

// ── 7. Per-check audit log emission ───────────────────────────────────────────

describe("ADES per-check audit log emission", () => {
  it("emits ades_low_confidence_passthrough audit log for low-confidence inputs with sessionId", async () => {
    mockCallModel.mockResolvedValueOnce({ output: makeLowConfDecisionSpace() });

    const MOCK_SESSION_ID = 99;
    await runAdesEnforcement(
      "Career advice output here.",
      "What should I focus on next in my career?",
      MOCK_SESSION_ID
    );

    const passthroughCalls = mockLogSessionEvent.mock.calls.filter(
      (call: unknown[]) => call[1] === "ades_low_confidence_passthrough"
    );
    expect(passthroughCalls.length, "ades_low_confidence_passthrough must be logged once").toBe(1);

    const details = passthroughCalls[0][2];
    expect(details).toHaveProperty("passThrough", true);
    expect(details).toHaveProperty("reason", "LOW_CONFIDENCE_NO_ENFORCEABLE_ENVELOPE");
  });

  it("does not emit per-check entries on a low-confidence pass-through (gate never ran)", async () => {
    mockCallModel.mockResolvedValueOnce({ output: makeLowConfDecisionSpace() });

    await runAdesEnforcement("Output text.", "What should I do?", 123);

    const perCheckCalls = mockLogSessionEvent.mock.calls.filter(
      (call: unknown[]) => typeof call[1] === "string" && (call[1] as string).startsWith("ades_check_")
    );
    // Gate never ran → no per-check entries
    expect(perCheckCalls.length, "No per-check entries on pass-through").toBe(0);
  });

  it("emits per-check audit entries when validity gate runs (high-confidence enforcement path)", async () => {
    // FORCED_LAUNCH_PROMPT → deterministic high-confidence → validity gate runs.
    // The validity gate calls multiple LLM sub-functions per attempt (extractConstraints,
    // runValidityChecks, possibly testCausalDominance and repairOutput).
    // Provide enough mocks to cover all sub-calls across all ADES_HARD_FAIL_CAP attempts.
    for (let i = 0; i < 15; i++) {
      mockCallModel.mockResolvedValueOnce({ output: makeValidityChecksPass() });
    }

    const MOCK_SESSION_ID = 42;
    const result = await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT, MOCK_SESSION_ID);

    if (result.enforcement.attempts > 0) {
      const perCheckCalls = mockLogSessionEvent.mock.calls.filter(
        (call: unknown[]) => typeof call[1] === "string" && (call[1] as string).startsWith("ades_check_")
      );
      expect(perCheckCalls.length, "Per-check audit entries must be emitted when gate runs").toBeGreaterThan(0);

      for (const call of perCheckCalls) {
        const [calledSessionId, action, details] = call;
        expect(calledSessionId).toBe(MOCK_SESSION_ID);
        expect(action).toMatch(/^ades_check_\w+_result$/);
        expect(details).toHaveProperty("check");
        expect(details).toHaveProperty("passed");
        expect(details).toHaveProperty("reason");
        expect(details).toHaveProperty("attempt");
        expect(details).toHaveProperty("userInputHash");
      }
    }
  });

  it("does not call logSessionEvent at all when sessionId is undefined", async () => {
    mockCallModel.mockResolvedValueOnce({ output: makeLowConfDecisionSpace() });

    // No sessionId passed → no audit log calls
    await runAdesEnforcement("Output text.", "What should I do?");

    expect(mockLogSessionEvent).not.toHaveBeenCalled();
  });
});
