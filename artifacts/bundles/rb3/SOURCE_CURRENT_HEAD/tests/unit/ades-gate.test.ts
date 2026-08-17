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

vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: vi.fn(),
  resolveAdminApiKey: vi.fn(),
  getAdminIntegratedProviders: vi.fn(() => []),
}));

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

import type { AdesDecisionSpace } from "../../server/lib/runtime/absolute-decision-enforcer";
import {
  runAdesEnforcement,
  deterministicFallbackParser,
  deterministicC3Check,
  classifyDecisionMode,
  clearDecisionSpaceCache,
  normalizeActionLabel,
  ADES_HARD_FAIL_CAP,
} from "../../server/lib/runtime/absolute-decision-enforcer";
import { callModel } from "../../server/lib/runtime/providers";
import { logSessionEvent } from "../../server/lib/runtime/audit-logger";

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

/**
 * Mock for the `extractConstraints` LLM sub-call.
 *
 * Shape parsed by extractConstraints (lines 1261-1274 in absolute-decision-enforcer.ts):
 *   { constraints, dominantConstraint, layers: { structural, emotional, legal, market }, decisionMode }
 *
 * All four constraint layers must be non-empty to pass the deterministic C5 check.
 * dominantConstraint must be non-empty so the deterministic C2 override does not force a fail.
 */
function makeExtractConstraintsPass(): string {
  return JSON.stringify({
    constraints: ["board-imposed deadline", "biased-data risk", "regulatory timeline"],
    dominantConstraint: "board-imposed deadline",
    layers: {
      structural: ["board-imposed hard deadline eliminates delay options"],
      emotional: ["urgency to act and avoid board conflict"],
      legal: ["regulatory compliance window closes if launch delayed"],
      market: ["market timing pressure from competitor launches"],
    },
    decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
  });
}

/**
 * Mock for the `runValidityChecks` LLM sub-call.
 *
 * Shape parsed by runValidityChecks (lines 1403-1438 in absolute-decision-enforcer.ts):
 *   {
 *     checks: { C1..C7: { pass, reason } },
 *     structuredOutput: {
 *       singleDecision, dominantConstraint,
 *       tradeoff: { protected, sacrificed },   ← note: nested tradeoff object
 *       reversalCondition,                      ← note: not reversalTrigger
 *       primaryFailureRisk
 *     }
 *   }
 *
 * The C0 gate (line 2163) requires singleDecision and dominantConstraint to be present
 * in structuredOutput for allPassed to hold.
 */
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
      tradeoff: {
        protected: "launch timeline",
        sacrificed: "additional QA cycles",
      },
      reversalCondition: "if error rate exceeds 2% in first 48 hours",
      primaryFailureRisk: "early error spike triggers rollback before stabilisation",
    },
  });
}

/**
 * Mock for the `testCausalDominance` LLM sub-call.
 *
 * Shape parsed by testCausalDominance (line 1351-1355 in absolute-decision-enforcer.ts):
 *   { operative: boolean, reasoning: string }
 *
 * operative must be true to let the C2 deterministic override keep C2 passing.
 * Called only when C2 LLM result passes AND structuredOutput.dominantConstraint is non-empty.
 */
function makeCausalDominancePass(): string {
  return JSON.stringify({
    operative: true,
    reasoning: "The board-imposed deadline is causally necessary — removing it would open delay as a valid option, changing the decision.",
  });
}

/**
 * Queue mock responses for one full while-loop attempt in which all checks pass.
 *
 * Each attempt consumes exactly 3 callModel responses in order:
 *   1. extractConstraints  → makeExtractConstraintsPass()
 *   2. runValidityChecks   → makeValidityChecksPass()
 *   3. testCausalDominance → makeCausalDominancePass()
 *      (only when C2 passes + dominantConstraint is present, which is true here)
 *
 * If all checks pass on attempt 1 the loop exits immediately, consuming exactly 3 mocks.
 * Provide additional sets for up to ADES_HARD_FAIL_CAP attempts as a safety buffer.
 */
function queueFullPassAttemptMocks(count = 1): void {
  for (let i = 0; i < count; i++) {
    mockCallModel.mockResolvedValueOnce({ output: makeExtractConstraintsPass() });
    mockCallModel.mockResolvedValueOnce({ output: makeValidityChecksPass() });
    mockCallModel.mockResolvedValueOnce({ output: makeCausalDominancePass() });
  }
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

  it("pass-through calls callModel zero times for out-of-domain inputs (domain bypass)", async () => {
    // Inputs outside the launch-decision ontology bypass ADES entirely — no LLM calls.
    // The LLM extractor is hardwired to launch verbs (launch/cancel/delay/retrain/etc.)
    // and would only fabricate ontology-fit nonsense for unrelated prompts, so the
    // bypass fires before extraction and skips the LLM call entirely.
    await runAdesEnforcement("An analysis of the situation.", "What patterns cause this?");

    // Zero calls — domain bypass returned before any LLM extraction.
    expect(mockCallModel).toHaveBeenCalledTimes(0);
  });
});

// ── 2. Enforcement NOT weakened for high/medium confidence ────────────────────

describe("ADES enforcement — high-confidence scenarios still enforce", () => {
  it("FORCED_LAUNCH_PROMPT triggers validity gate (deterministic high-confidence extraction)", async () => {
    // FORCED_LAUNCH_PROMPT contains explicit forced-choice markers that the deterministic
    // parser extracts with high confidence. ADES must enter the validity gate (not pass-through).
    //
    // Each while-loop attempt consumes 3 callModel responses in order:
    //   1. extractConstraints  → makeExtractConstraintsPass()
    //      - Provides dominantConstraint (non-empty) so the deterministic C2 override does NOT
    //        force a fail, and all four constraint layers (structural/emotional/legal/market) so
    //        the deterministic C5 override does NOT force a fail.
    //   2. runValidityChecks   → makeValidityChecksPass()
    //      - All C1–C7 pass. structuredOutput uses correct field names:
    //        tradeoff.{ protected, sacrificed } and reversalCondition (not the old flat names).
    //        singleDecision + dominantConstraint are present so the C0 gate also passes.
    //   3. testCausalDominance → makeCausalDominancePass()
    //      - operative: true, so the C2 causal-dominance deterministic override keeps C2 passing.
    //
    // The VALID_LAUNCH_OUTPUT starts with "DECISION: Launch now with minor safeguards."
    // extractOutputFieldsForAdes extracts "Launch now with minor safeguards" from that heading,
    // resolveNormalizedDecisionAction maps it to "launch_now_with_minor_safeguards", and the
    // deterministic C3 gate confirms it is in normalizedAvailableActions — so C3 passes.
    //
    // With all deterministic overrides satisfied and all LLM checks passing, the gate exits
    // after attempt 1 with passed: true.  We queue ADES_HARD_FAIL_CAP sets as a safety buffer.
    queueFullPassAttemptMocks(ADES_HARD_FAIL_CAP);

    const result = await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    // Gate must have been entered (not a low-confidence pass-through)
    expect(result.enforcement.decisionMode).toBe("HIGH_STAKES_CONSTRAINED_DECISION");
    // Must have entered the validity gate
    expect(result.enforcement.attempts).toBeGreaterThanOrEqual(1);
    // With a complete mock harness all 7 checks + deterministic overrides pass on attempt 1
    expect(result.enforcement.passed).toBe(true);
    expect(result.enforcement.hardFailCap).toBe(false);
    expect(result.enforcement.failedChecks).toHaveLength(0);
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

// ── 7. Repair-output path ─────────────────────────────────────────────────────

/**
 * Mock for the `runValidityChecks` LLM sub-call where C4 fails.
 *
 * Identical to makeValidityChecksPass() except C4 returns pass: false.
 * C4 checks that the tradeoff is explicit (protects X, sacrifices Y).
 * All other checks (C1–C3, C5–C7) and structuredOutput remain valid so that
 * the only failure is C4 and the loop enters repairOutput before attempt 2.
 */
function makeValidityChecksC4Fail(): string {
  return JSON.stringify({
    checks: {
      C1: { pass: true, reason: "Single committed decision present" },
      C2: { pass: true, reason: "Dominant constraint drives outcome" },
      C3: { pass: true, reason: "Decision maps to available action" },
      C4: { pass: false, reason: "Tradeoff is not explicit — protected and sacrificed values are missing" },
      C5: { pass: true, reason: "All four constraint layers represented" },
      C6: { pass: true, reason: "Reversal trigger is specific and measurable" },
      C7: { pass: true, reason: "No hedging language present" },
    },
    structuredOutput: {
      singleDecision: "launch now with minor safeguards",
      dominantConstraint: "board-imposed deadline",
      tradeoff: {
        protected: "",
        sacrificed: "",
      },
      reversalCondition: "if error rate exceeds 2% in first 48 hours",
      primaryFailureRisk: "early error spike triggers rollback before stabilisation",
    },
  });
}

/**
 * Factory for the repairOutput LLM sub-call response.
 *
 * repairOutput is called when one or more validity checks fail and
 * `attempts < ADES_HARD_FAIL_CAP`. It returns a plain text string —
 * the repaired protocol output — NOT JSON. The repaired text must
 * include an explicit tradeoff so that C4 passes on the next attempt.
 *
 * Shape: raw text matching the VALID_LAUNCH_OUTPUT format, with an
 * explicit TRADEOFF line added to satisfy the C4 check.
 */
function makeRepairOutput(): string {
  return [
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
}

describe("ADES repair-output path", () => {
  it("calls repairOutput when C4 fails on attempt 1, then passes on attempt 2", async () => {
    // ── Attempt 1: C4 fails ─────────────────────────────────────────────────
    // Sequence: extractConstraints → runValidityChecks (C4 fail) → testCausalDominance
    // C2 passes and dominantConstraint is present, so testCausalDominance is still called.
    mockCallModel.mockResolvedValueOnce({ output: makeExtractConstraintsPass() });
    mockCallModel.mockResolvedValueOnce({ output: makeValidityChecksC4Fail() });
    mockCallModel.mockResolvedValueOnce({ output: makeCausalDominancePass() });

    // ── repairOutput call ───────────────────────────────────────────────────
    // C4 failed → attempts (1) < ADES_HARD_FAIL_CAP (3) → repairOutput is invoked.
    // repairOutput issues one callModel call and returns the repaired plain-text output.
    mockCallModel.mockResolvedValueOnce({ output: makeRepairOutput() });

    // ── Attempt 2: all checks pass ──────────────────────────────────────────
    // Loop re-runs with the repaired output; all C1–C7 pass this time.
    mockCallModel.mockResolvedValueOnce({ output: makeExtractConstraintsPass() });
    mockCallModel.mockResolvedValueOnce({ output: makeValidityChecksPass() });
    mockCallModel.mockResolvedValueOnce({ output: makeCausalDominancePass() });

    const result = await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    // Gate must have passed after repair
    expect(result.enforcement.passed).toBe(true);
    expect(result.enforcement.hardFailCap).toBe(false);
    expect(result.enforcement.failedChecks).toHaveLength(0);

    // Two while-loop iterations ran (attempt 1 + attempt 2)
    expect(result.enforcement.attempts).toBe(2);

    // 7 total callModel calls confirm repairOutput was triggered:
    //   attempt-1: 3 (extract + validity + causal)
    //   repair:    1 (repairOutput sub-call)
    //   attempt-2: 3 (extract + validity + causal)
    expect(mockCallModel).toHaveBeenCalledTimes(7);
  });

  it("repairOutput is NOT called when all checks pass on attempt 1", async () => {
    // Baseline: full-pass attempt 1 → loop exits immediately, repairOutput skipped.
    queueFullPassAttemptMocks(1);

    await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    // Only 3 calls: extractConstraints + runValidityChecks + testCausalDominance
    expect(mockCallModel).toHaveBeenCalledTimes(3);
  });
});

// ── 8. Per-check audit log emission ───────────────────────────────────────────

describe("ADES per-check audit log emission", () => {
  it("emits ades_enforcement_bypass_domain_mismatch audit log for out-of-domain inputs with sessionId", async () => {
    // Out-of-domain inputs (no launch verbs) bypass ADES before extraction runs.
    const MOCK_SESSION_ID = 99;
    await runAdesEnforcement(
      "Career advice output here.",
      "What should I focus on next in my career?",
      MOCK_SESSION_ID
    );

    const bypassCalls = mockLogSessionEvent.mock.calls.filter(
      (call: unknown[]) => call[1] === "ades_enforcement_bypass_domain_mismatch"
    );
    expect(bypassCalls.length, "ades_enforcement_bypass_domain_mismatch must be logged once").toBe(1);

    const details = bypassCalls[0][2];
    expect(details).toHaveProperty("reason", "user_input_outside_launch_decision_ontology");
    expect(details).toHaveProperty("userInputHash");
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
    // Use the complete ordered mock harness so all sub-calls receive the correct response shape.
    queueFullPassAttemptMocks(ADES_HARD_FAIL_CAP);

    const MOCK_SESSION_ID = 42;
    const result = await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT, MOCK_SESSION_ID);

    expect(result.enforcement.attempts).toBeGreaterThan(0);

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
  });

  it("does not call logSessionEvent at all when sessionId is undefined", async () => {
    mockCallModel.mockResolvedValueOnce({ output: makeLowConfDecisionSpace() });

    // No sessionId passed → no audit log calls
    await runAdesEnforcement("Output text.", "What should I do?");

    expect(mockLogSessionEvent).not.toHaveBeenCalled();
  });
});

// ── 8. Deterministic override isolation ────────────────────────────────────────

describe("ADES deterministic override isolation", () => {
  /**
   * C2 forced fail: extractConstraints returns empty dominantConstraint.
   *
   * Even though the LLM validity check marks C2 as passing, the deterministic
   * override at lines 1935-1944 of absolute-decision-enforcer.ts immediately
   * forces C2 to fail with failureCode "C2". Because checks[c2Index].passed
   * becomes false before the causal-dominance block (line 1947), testCausalDominance
   * is also skipped — saving one LLM call per attempt.
   *
   * LLM call sequence per attempt (ADES_HARD_FAIL_CAP = 3):
   *   1. extractConstraints  → empty dominantConstraint, all 4 layers present
   *   2. runValidityChecks   → C2 passes from LLM (override fires after)
   *   3. repairOutput        → only on attempts 0 and 1 (not on last attempt)
   */
  it("C2 forced fail: empty dominantConstraint in extractConstraints overrides LLM C2 pass to fail", async () => {
    const makeExtractConstraintsNoDominant = (): string =>
      JSON.stringify({
        constraints: ["some constraint"],
        dominantConstraint: "",
        layers: {
          structural: ["structural signal"],
          emotional: ["emotional signal"],
          legal: ["legal signal"],
          market: ["market signal"],
        },
        decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
      });

    for (let i = 0; i < ADES_HARD_FAIL_CAP; i++) {
      mockCallModel.mockResolvedValueOnce({ output: makeExtractConstraintsNoDominant() });
      mockCallModel.mockResolvedValueOnce({ output: makeValidityChecksPass() });
      if (i < ADES_HARD_FAIL_CAP - 1) {
        mockCallModel.mockResolvedValueOnce({ output: VALID_LAUNCH_OUTPUT });
      }
    }

    const result = await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    expect(result.enforcement.passed).toBe(false);
    expect(result.enforcement.hardFailCap).toBe(true);

    const c2Check = result.enforcement.validityChecks.find(c => c.check.startsWith("C2"));
    expect(c2Check).toBeDefined();
    expect(c2Check!.passed).toBe(false);
    expect(c2Check!.failureCode).toBe("C2");
    expect(c2Check!.reason).toMatch(/dominant constraint/i);
  });

  /**
   * C5 forced fail: extractConstraints returns a missing constraint layer.
   *
   * dominantConstraint is non-empty so the C2 deterministic override does not fire.
   * The legal layer is empty → the C5 override at lines 1963-1981 forces C5 to fail.
   * Because C2 passes and structuredOutput.dominantConstraint is present, testCausalDominance
   * is still called (one extra LLM call per attempt compared to the C2 forced-fail scenario).
   *
   * LLM call sequence per attempt:
   *   1. extractConstraints  → dominantConstraint present, legal layer empty
   *   2. runValidityChecks   → C5 passes from LLM (override fires after)
   *   3. testCausalDominance → operative: true (C2 still passes)
   *   4. repairOutput        → only on attempts 0 and 1
   */
  it("C5 forced fail: missing constraint layer in extractConstraints overrides LLM C5 pass to fail", async () => {
    const makeExtractConstraintsMissingLayer = (): string =>
      JSON.stringify({
        constraints: ["board deadline"],
        dominantConstraint: "board-imposed deadline",
        layers: {
          structural: ["structural signal"],
          emotional: ["emotional signal"],
          legal: [],
          market: ["market signal"],
        },
        decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
      });

    for (let i = 0; i < ADES_HARD_FAIL_CAP; i++) {
      mockCallModel.mockResolvedValueOnce({ output: makeExtractConstraintsMissingLayer() });
      mockCallModel.mockResolvedValueOnce({ output: makeValidityChecksPass() });
      mockCallModel.mockResolvedValueOnce({ output: makeCausalDominancePass() });
      if (i < ADES_HARD_FAIL_CAP - 1) {
        mockCallModel.mockResolvedValueOnce({ output: VALID_LAUNCH_OUTPUT });
      }
    }

    const result = await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    expect(result.enforcement.passed).toBe(false);
    expect(result.enforcement.hardFailCap).toBe(true);

    const c5Check = result.enforcement.validityChecks.find(c => c.check.startsWith("C5"));
    expect(c5Check).toBeDefined();
    expect(c5Check!.passed).toBe(false);
    expect(c5Check!.failureCode).toBe("C5");
    expect(c5Check!.reason).toMatch(/LEGAL/);
    expect(c5Check!.reason).toMatch(/absent/i);
  });

  /**
   * C3 hard-fail — COMMITTED_DECISION_NOT_EXTRACTABLE.
   *
   * The output contains two competing DECISION headings. extractOutputFieldsForAdes
   * detects decisionMatches > 1 and returns committedDecision: null with
   * extractionMethod: "failed". The C3 gate at line 1998 triggers an early return
   * (no loop retry), producing rejectionReason "COMMITTED_DECISION_NOT_EXTRACTABLE".
   *
   * LLM call sequence (early return after first attempt — no repairOutput):
   *   1. extractConstraints  → passing (dominantConstraint + all 4 layers)
   *   2. runValidityChecks   → all checks pass (C2 pass + structuredOutput.dominantConstraint)
   *   3. testCausalDominance → operative: true
   *   (early return — no repairOutput call)
   */
  it("C3 hard-fail COMMITTED_DECISION_NOT_EXTRACTABLE: two competing DECISION headings → early exit with specific payload", async () => {
    mockCallModel.mockResolvedValueOnce({ output: makeExtractConstraintsPass() });
    mockCallModel.mockResolvedValueOnce({ output: makeValidityChecksPass() });
    mockCallModel.mockResolvedValueOnce({ output: makeCausalDominancePass() });

    const ambiguousOutput = [
      "DECISION: Launch now with minor safeguards.",
      "",
      "RATIONALE: The board deadline eliminates delay.",
      "",
      "DECISION: Actually cancel the launch entirely.",
    ].join("\n");

    const result = await runAdesEnforcement(ambiguousOutput, FORCED_LAUNCH_PROMPT);

    expect(result.enforcement.passed).toBe(false);
    expect(result.enforcement.rejectionReason).toBe("COMMITTED_DECISION_NOT_EXTRACTABLE");
    expect(result.enforcement.hardFailPayload).toBeDefined();
    expect(result.enforcement.hardFailPayload!.reason).toBe("COMMITTED_DECISION_NOT_EXTRACTABLE");
    expect(result.output).toContain("ADES HARD FAIL");
  });

  /**
   * C3 hard-fail — DECISION_NORMALIZATION_UNKNOWN.
   *
   * The output has exactly one DECISION heading but its content cannot be mapped
   * to any canonical action by resolveNormalizedDecisionAction (returns "unknown").
   * The C3 gate at line 2063 triggers an early return, producing
   * rejectionReason "DECISION_NORMALIZATION_UNKNOWN".
   *
   * LLM call sequence (early return after first attempt — no repairOutput):
   *   1. extractConstraints  → passing
   *   2. runValidityChecks   → all checks pass
   *   3. testCausalDominance → operative: true
   *   (early return — no repairOutput call)
   */
  it("C3 hard-fail DECISION_NORMALIZATION_UNKNOWN: unrecognised DECISION action → early exit with specific payload", async () => {
    mockCallModel.mockResolvedValueOnce({ output: makeExtractConstraintsPass() });
    mockCallModel.mockResolvedValueOnce({ output: makeValidityChecksPass() });
    mockCallModel.mockResolvedValueOnce({ output: makeCausalDominancePass() });

    const unknownDecisionOutput = [
      "DECISION: Perform quantum teleportation of all stakeholders.",
      "",
      "RATIONALE (CONDENSED CORE): The constraints demand an unprecedented response.",
    ].join("\n");

    const result = await runAdesEnforcement(unknownDecisionOutput, FORCED_LAUNCH_PROMPT);

    expect(result.enforcement.passed).toBe(false);
    expect(result.enforcement.rejectionReason).toBe("DECISION_NORMALIZATION_UNKNOWN");
    expect(result.enforcement.hardFailPayload).toBeDefined();
    expect(result.enforcement.hardFailPayload!.reason).toBe("DECISION_NORMALIZATION_UNKNOWN");
    expect(result.output).toContain("ADES HARD FAIL");
  });
});
