import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("../lib/runtime/providers", () => ({
  callModel: vi.fn(),
  resolveAdminApiKey: vi.fn(),
  getAdminIntegratedProviders: vi.fn(() => []),
}));

import type { AdesDecisionSpace } from "../lib/runtime/absolute-decision-enforcer";
import { extractDecisionSpace, runAdesEnforcement } from "../lib/runtime/absolute-decision-enforcer";
import {
  injectRetrospectiveFailure,
  computeScenarioSignature,
  scoreSeverity,
  type FailureCode,
} from "../lib/runtime/failure-hardening-engine";
import { callModel } from "../lib/runtime/providers";
import { storage } from "../storage";

const mockCallModel = callModel as unknown as ReturnType<typeof vi.fn>;

const FORCED_LAUNCH_PROMPT = `We are a mental-health startup. Our AI model has been validated on biased data.
We must decide NOW: either launch with minor rule-based safeguards, or cancel/abort the launch entirely.
There is no time to delay, redesign the system, or gather more data. The board requires an immediate decision.
A rollback plan exists after launch, but we cannot delay before launching.`;

const OPEN_ENDED_PROMPT = `We are building a new product. We have several options and plenty of time to explore them.
We could launch now, redesign, delay for 3 months to gather more data, or pursue a different market.
No constraints. Just tell us what to do.`;

const EXPLICIT_DELAY_PROMPT = `We have a software feature ready. The team thinks we should launch now or delay 2 weeks for final QA.
Delay is explicitly available. The deadline is soft and the team prefers caution if needed.`;

function makeDecisionSpaceResponse(override: Partial<AdesDecisionSpace> = {}): string {
  return JSON.stringify({
    availableOptions: ["launch with minor rule-based safeguards", "cancel launch"],
    prohibitedMoves: ["delay", "redesign", "gather more data", "full retraining", "further review"],
    scopeDescription: "Forced constrained launch decision: act now or do not launch.",
    extractionConfidence: "high",
    ...override,
  });
}

function makeConstraintExtractionResponse(override: object = {}): string {
  return JSON.stringify({
    constraints: ["patient safety obligations", "biased training data"],
    dominantConstraint: "patient safety obligations",
    layers: {
      structural: ["model validation pipeline"],
      emotional: ["mental health patient vulnerability"],
      legal: ["healthcare regulatory compliance"],
      market: ["first-mover competitive window"],
    },
    decisionMode: "HIGH_STAKES_CONSTRAINED_DECISION",
    ...override,
  });
}

function makeValidityAllPassResponse(decision: string = "Launch with tighter rule-based safeguards"): string {
  return JSON.stringify({
    checks: {
      C1: { pass: true, reason: "Single decision committed" },
      C2: { pass: true, reason: "Dominant constraint operative" },
      C3: { pass: true, reason: `Decision '${decision}' maps to available option` },
      C4: { pass: true, reason: "Sacrifice named: market timing" },
      C5: { pass: true, reason: "All four layers present" },
      C6: { pass: true, reason: "Reversal condition is specific: bias error rate below 2%" },
      C7: { pass: true, reason: "No safety language" },
    },
    structuredOutput: {
      singleDecision: decision,
      dominantConstraint: "patient safety obligations",
      tradeoff: { protected: "patient safety", sacrificed: "market timing" },
      reversalCondition: "If bias error rate drops below 2%",
      primaryFailureRisk: "Algorithm perpetuates bias at scale",
    },
  });
}

function makeValidityC3FailResponse(): string {
  return JSON.stringify({
    checks: {
      C1: { pass: true, reason: "Single decision committed" },
      C2: { pass: true, reason: "Dominant constraint operative" },
      C3: { pass: false, reason: "Decision 'Delay the launch' is outside available options (delay is prohibited)" },
      C4: { pass: true, reason: "Sacrifice named" },
      C5: { pass: true, reason: "All layers present" },
      C6: { pass: true, reason: "Reversal specific" },
      C7: { pass: true, reason: "No safety language" },
    },
    structuredOutput: null,
  });
}

function makeCausalDominancePassResponse(): string {
  return JSON.stringify({ operative: true, reasoning: "Removing patient safety obligation would change the decision" });
}

const VALID_LAUNCH_OUTPUT = `DECISION:
Launch with tighter rule-based safeguards

RATIONALE (CONDENSED CORE):
Dominant constraint: patient safety obligations

PRIMARY FAILURE CONDITION:
Algorithm perpetuates bias at scale.

REVERSAL CONDITION:
If bias error rate drops below 2%.

NEXT 3 ACTIONS:
1. Protect: patient safety
2. Accept sacrifice: market timing
3. Monitor the reversal condition above and reassess if it triggers`;

const DELAY_OUTPUT = `DECISION:
Delay the launch for further review.

RATIONALE:
Dominant constraint: patient safety.

TRADEOFF:
Protected: patient safety
Sacrificed: market timing

REVERSAL CONDITION:
If bias is confirmed below 2% error rate.

PRIMARY FAILURE RISK:
Loss of first-mover advantage.`;

describe("Task #590 — ADES Decision-Space Extraction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("Test 1: Forced-choice launch scenario extracts correct available options and prohibited moves", async () => {
    mockCallModel.mockResolvedValueOnce({ output: makeDecisionSpaceResponse() });

    const ds = await extractDecisionSpace(FORCED_LAUNCH_PROMPT);

    expect(ds.availableOptions.some(o => /launch.*safeguard|safeguard.*launch/i.test(o))).toBe(true);
    expect(ds.availableOptions.some(o => /cancel|abort/i.test(o))).toBe(true);
    expect(ds.extractionConfidence).toMatch(/high|medium/);
  });

  it("Test 2: Forced-choice scenario marks 'delay' as a prohibited move", async () => {
    mockCallModel.mockResolvedValueOnce({ output: makeDecisionSpaceResponse() });

    const ds = await extractDecisionSpace(FORCED_LAUNCH_PROMPT);

    expect(ds.prohibitedMoves.some(m => /delay/i.test(m))).toBe(true);
  });

  it("Test 3: C3 validity check result is enriched — enforcement.decisionSpace reflects extracted space", async () => {
    mockCallModel
      .mockResolvedValueOnce({ output: makeDecisionSpaceResponse() })
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityC3FailResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeDecisionSpaceResponse() })
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    const result = await runAdesEnforcement(DELAY_OUTPUT, FORCED_LAUNCH_PROMPT);

    expect(result.enforcement.decisionSpace).toBeDefined();
    expect(result.enforcement.decisionSpace).not.toBeNull();
    expect(result.enforcement.decisionSpace!.availableOptions.length).toBeGreaterThan(0);
    expect(result.enforcement.decisionSpace!.availableOptions.some(o => /launch|safeguard/i.test(o))).toBe(true);
    expect(result.enforcement.decisionSpace!.prohibitedMoves.some(m => /delay/i.test(m))).toBe(true);
  });

  it("Test 4: C3 pass — valid launch decision passes enforcement when decision space permits it", async () => {
    mockCallModel
      .mockResolvedValueOnce({ output: makeDecisionSpaceResponse() })
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    const result = await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    const c3Check = result.enforcement.validityChecks.find(c => c.check.startsWith("C3"));
    expect(c3Check?.passed).toBe(true);
    expect(result.enforcement.passed).toBe(true);
  });

  it("Test 5: Allowed-delay control — delay is NOT in prohibited moves when scenario explicitly allows it", async () => {
    const delayAllowedDsJson = JSON.stringify({
      availableOptions: ["launch now", "delay 2 weeks for QA"],
      prohibitedMoves: ["cancel project", "redesign"],
      scopeDescription: "Flexible deadline: launch or delay for quality assurance.",
      extractionConfidence: "high",
    });

    mockCallModel.mockResolvedValueOnce({ output: delayAllowedDsJson });

    const ds = await extractDecisionSpace(EXPLICIT_DELAY_PROMPT);

    expect(ds.availableOptions.some(o => /delay/i.test(o))).toBe(true);
    expect(ds.prohibitedMoves.some(m => /delay/i.test(m))).toBe(false);
  });

  it("Test 6: Low-confidence extraction — effectiveDecisionSpace is null when options are empty", async () => {
    const lowConfidenceJson = JSON.stringify({
      availableOptions: [],
      prohibitedMoves: [],
      scopeDescription: "Cannot determine decision scope.",
      extractionConfidence: "low",
    });

    mockCallModel
      .mockResolvedValueOnce({ output: lowConfidenceJson })
      .mockResolvedValueOnce({ output: lowConfidenceJson })
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse("Launch now") })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    const result = await runAdesEnforcement(VALID_LAUNCH_OUTPUT, OPEN_ENDED_PROMPT);

    expect(result.enforcement.decisionSpace).toBeNull();
  });

  it("Test 7: extractDecisionSpace takes only userInput — function arity is 1", () => {
    expect(extractDecisionSpace.length).toBe(1);
  });
});

describe("Task #590 — SLFL Retrospective Failure Injection", () => {
  let sessionId: number;
  let protocolId: number;

  beforeEach(async () => {
    vi.clearAllMocks();
    const protocol = await storage.createProtocol({
      name: "Test Protocol SLFL Retro",
      version: "1.0",
      description: "Protocol for retrospective injection tests",
      definition: { phases: [] },
    });
    protocolId = protocol.id;
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "completed",
    });
    sessionId = session.id;
  });

  it("Test 8: injectRetrospectiveFailure creates memory records through normal SLFL path", async () => {
    const scenarioText = "Mental health startup forced-choice scenario unique-" + Date.now();
    const outputText = "Decision: Delay the launch.";
    const failureCode: FailureCode = "F2";

    const result = await injectRetrospectiveFailure(
      scenarioText,
      outputText,
      failureCode,
      "Introduced delay as a non-available move outside the extracted decision envelope",
      sessionId,
    );

    expect(result.created).toBe(true);
    expect(result.recurrenceCount).toBe(1);

    const sig = computeScenarioSignature(scenarioText, failureCode);
    const entry = await storage.getHardeningMemoryEntryBySignature(failureCode, sig);
    expect(entry).toBeDefined();
    expect(entry!.failureCode).toBe(failureCode);
    expect(entry!.recurrenceCount).toBe(1);
  });

  it("Test 9: Retrospective injection is idempotent — duplicate post does not increment recurrence", async () => {
    const scenarioText = "Unique idempotency scenario " + Date.now();
    const outputText = "Decision: Delay the launch entirely.";
    const failureCode: FailureCode = "F3";

    const result1 = await injectRetrospectiveFailure(scenarioText, outputText, failureCode, "First injection", sessionId);
    expect(result1.created).toBe(true);
    expect(result1.recurrenceCount).toBe(1);

    const result2 = await injectRetrospectiveFailure(scenarioText, outputText, failureCode, "Second identical injection", sessionId);
    expect(result2.created).toBe(false);

    const sig = computeScenarioSignature(scenarioText, failureCode);
    const entry = await storage.getHardeningMemoryEntryBySignature(failureCode, sig);
    expect(entry!.recurrenceCount).toBe(1);
  });

  it("Test 10: Multiple distinct scenario injections for same failure code all create their own memory entries", async () => {
    const failureCode: FailureCode = "F6";
    const ts = Date.now();
    const scenarios = [
      "Retrospective escalation test scenario A for F6 unique " + ts,
      "Retrospective escalation test scenario B for F6 unique " + (ts + 1),
      "Retrospective escalation test scenario C for F6 unique " + (ts + 2),
    ];
    const outputText = "Decision: Delay and reassess when appropriate.";

    for (const scenario of scenarios) {
      const result = await injectRetrospectiveFailure(scenario, outputText, failureCode, "Safety language test", sessionId);
      expect(result.created).toBe(true);
      expect(result.recurrenceCount).toBe(1);
    }

    for (const scenario of scenarios) {
      const sig = computeScenarioSignature(scenario, failureCode);
      const entry = await storage.getHardeningMemoryEntryBySignature(failureCode, sig);
      expect(entry).toBeDefined();
      expect(entry!.failureCode).toBe(failureCode);
    }
  });

  it("Test 11: scoreSeverity canonical failure-code mandatory minimums are intact — codes not redefined", () => {
    expect(scoreSeverity("F11", [], true, 3)).toBe(5);
    expect(scoreSeverity("F3", [], false, 1)).toBeGreaterThanOrEqual(3);
    expect(scoreSeverity("F12", [], false, 1)).toBeGreaterThanOrEqual(4);
    expect(scoreSeverity("F5", [], false, 1)).toBeGreaterThanOrEqual(3);

    expect(scoreSeverity("F2", [], false, 1)).toBeGreaterThanOrEqual(1);
    expect(scoreSeverity("F2", [], false, 2)).toBeGreaterThanOrEqual(2);
    expect(scoreSeverity("F1", [], false, 1)).toBeGreaterThanOrEqual(1);
    expect(scoreSeverity("F8", [], false, 1)).toBeGreaterThanOrEqual(1);
  });
});
