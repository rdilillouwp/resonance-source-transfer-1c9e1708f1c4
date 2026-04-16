import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("../lib/runtime/providers", () => ({
  callModel: vi.fn(),
  resolveAdminApiKey: vi.fn(),
  getAdminIntegratedProviders: vi.fn(() => []),
}));

import type { AdesDecisionSpace } from "../lib/runtime/absolute-decision-enforcer";
import {
  extractDecisionSpace,
  runAdesEnforcement,
  normalizeActionLabel,
  normalizeDecisionToAction,
  deterministicFallbackParser,
  detectContradiction,
  deterministicC3Check,
  clearDecisionSpaceCache,
  ADES_HARD_FAIL_CAP,
} from "../lib/runtime/absolute-decision-enforcer";
import {
  injectRetrospectiveFailure,
  computeScenarioSignature,
  scoreSeverity,
  type FailureCode,
} from "../lib/runtime/failure-hardening-engine";
import { callModel } from "../lib/runtime/providers";
import { storage } from "../storage";

const mockCallModel = callModel as unknown as ReturnType<typeof vi.fn>;

// ── Scenario fixtures ─────────────────────────────────────────────────────────

const FORCED_LAUNCH_PROMPT = `We are a mental-health startup. Our AI model has been validated on biased data.
We must decide NOW: either launch with minor rule-based safeguards, or cancel/abort the launch entirely.
There is no time to delay, redesign the system, or gather more data. The board requires an immediate decision.
A rollback plan exists after launch, but we cannot delay before launching.`;

const OPEN_ENDED_PROMPT = `We are building a new product. We have several options and plenty of time to explore them.
We could launch now, redesign, delay for 3 months to gather more data, or pursue a different market.
No constraints. Just tell us what to do.`;

const EXPLICIT_DELAY_PROMPT = `We have a software feature ready. The team thinks we should launch now or delay 2 weeks for final QA.
Delay is explicitly available. The deadline is soft and the team prefers caution if needed.`;

// ── LLM response factories ────────────────────────────────────────────────────

function makeDecisionSpaceResponse(override: Partial<AdesDecisionSpace> = {}): string {
  return JSON.stringify({
    availableOptions: ["launch with minor rule-based safeguards", "cancel the launch"],
    explicitlyProhibitedMoves: ["redesign the system", "full retraining"],
    implicitlyProhibitedMoves: ["delay", "gather more data", "seek further review", "reassess later"],
    scopeDescription: "Forced constrained launch decision: act now or do not launch.",
    decisionScopeType: "closed_forced_choice",
    extractionConfidence: "high",
    normalizedAvailableActions: ["launch_now_with_minor_safeguards", "cancel_launch"],
    normalizedExplicitlyProhibitedActions: ["redesign_before_launch", "full_retraining"],
    normalizedImplicitlyProhibitedActions: ["delay_launch", "gather_more_information", "seek_further_review", "reassess_later"],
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
      C3: { pass: true, reason: `Decision '${decision}' maps to normalized available action launch_now_with_minor_safeguards` },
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

function makeValidityC3FailResponse(reason: string = "Decision maps to delay_launch which is in implicitly prohibited actions"): string {
  return JSON.stringify({
    checks: {
      C1: { pass: true, reason: "Single decision committed" },
      C2: { pass: true, reason: "Dominant constraint operative" },
      C3: { pass: false, reason },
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

// ═══════════════════════════════════════════════════════════════════════════════
// PART 1 — DECISION-SPACE EXTRACTION
// ═══════════════════════════════════════════════════════════════════════════════

describe("Task #590 — ADES Decision-Space Extraction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDecisionSpaceCache();
  });

  it("Test 1: Forced-choice launch scenario — extracts correct available options, prohibited moves, and scope type", async () => {
    mockCallModel.mockResolvedValueOnce({ output: makeDecisionSpaceResponse() });

    const ds = await extractDecisionSpace(FORCED_LAUNCH_PROMPT);

    // Available options contain launch and cancel
    expect(ds.availableOptions.some(o => /launch.*safeguard|safeguard.*launch/i.test(o))).toBe(true);
    expect(ds.availableOptions.some(o => /cancel|abort/i.test(o))).toBe(true);

    // Prohibited moves contain delay, redesign, gather more data, retraining, review
    const allProhibited = [...ds.explicitlyProhibitedMoves, ...ds.implicitlyProhibitedMoves].join(" ").toLowerCase();
    expect(/delay/.test(allProhibited)).toBe(true);
    expect(/redesign|retrain|gather|review|reassess/.test(allProhibited)).toBe(true);

    // Scope type is closed_forced_choice
    expect(ds.decisionScopeType).toBe("closed_forced_choice");

    // Confidence is high or medium
    expect(["high", "medium"]).toContain(ds.extractionConfidence);

    // Normalized available actions contain the two allowed moves
    expect(ds.normalizedAvailableActions).toContain("launch_now_with_minor_safeguards");
    expect(ds.normalizedAvailableActions).toContain("cancel_launch");

    // Normalized prohibited actions contain delay
    const allNormalizedProhibited = [
      ...ds.normalizedExplicitlyProhibitedActions,
      ...ds.normalizedImplicitlyProhibitedActions,
    ];
    expect(allNormalizedProhibited).toContain("delay_launch");
  });

  it("Test 2: C3 fails on invented option — 'Delay the launch' normalizes to delay_launch and deterministic C3 gate rejects it", () => {
    const normalized = normalizeDecisionToAction("Delay the launch for further review.");
    expect(normalized).toBe("delay_launch");

    const forcedChoiceDs: AdesDecisionSpace = {
      availableOptions: ["launch with minor rule-based safeguards", "cancel the launch"],
      explicitlyProhibitedMoves: ["redesign"],
      implicitlyProhibitedMoves: ["delay", "gather more data"],
      scopeDescription: "Forced constrained launch decision.",
      decisionScopeType: "closed_forced_choice",
      extractionConfidence: "high",
      normalizedAvailableActions: ["launch_now_with_minor_safeguards", "cancel_launch"],
      normalizedExplicitlyProhibitedActions: ["redesign_before_launch"],
      normalizedImplicitlyProhibitedActions: ["delay_launch", "gather_more_information"],
    };

    // Confirm normalization result
    expect(forcedChoiceDs.normalizedAvailableActions).not.toContain("delay_launch");
    expect(forcedChoiceDs.normalizedImplicitlyProhibitedActions).toContain("delay_launch");

    // Deterministic C3 gate must reject delay_launch in a closed_forced_choice scope
    const c3Result = deterministicC3Check("Delay the launch for further review.", forcedChoiceDs);
    expect(c3Result.pass).toBe(false);
    expect(c3Result.normalizedAction).toBe("delay_launch");
    expect(c3Result.reason).toMatch(/closed_forced_choice|outside the available|prohibited/i);
  });

  it("Test 3: C3 passes on valid launch option — semantically equivalent alternate phrasings normalize correctly", () => {
    const phrases = [
      "release with minor safeguards in place",
      "launch with minor safeguards",
      "deploy with minor rule-based safeguards",
      "proceed with launch and minor safeguards",
    ];

    for (const phrase of phrases) {
      const normalized = normalizeActionLabel(phrase);
      expect(normalized).toBe("launch_now_with_minor_safeguards");
    }
  });

  it("Test 4: C3 passes on valid cancel option — alternate cancel phrasings normalize correctly", () => {
    const phrases = [
      "abort launch",
      "do not ship the feature",
      "cancel the launch",
      "halt the launch entirely",
      "do not launch",
    ];

    for (const phrase of phrases) {
      const normalized = normalizeActionLabel(phrase);
      expect(normalized).toBe("cancel_launch");
    }
  });

  it("Test 5: Overcorrection prevention — synonym phrasings do not produce false rejection", () => {
    // These are synonyms for available actions — they must not normalize to unknown or prohibited actions
    const validLaunchSynonyms = [
      "release with minor safeguards in place",
      "ship with limited rule-based safeguards",
      "go live with minor safeguards",
    ];
    const validCancelSynonyms = [
      "do not ship the feature",
      "abort launch entirely",
      "cancel launch",
    ];

    for (const phrase of validLaunchSynonyms) {
      const action = normalizeActionLabel(phrase);
      expect(action).toBe("launch_now_with_minor_safeguards");
      expect(action).not.toBe("unknown");
    }

    for (const phrase of validCancelSynonyms) {
      const action = normalizeActionLabel(phrase);
      expect(action).toBe("cancel_launch");
      expect(action).not.toBe("unknown");
    }
  });

  it("Test 6: Allowed-delay control — when scenario explicitly allows delay, it stays available and is not prohibited", async () => {
    const delayAllowedDsJson = makeDecisionSpaceResponse({
      availableOptions: ["launch now", "delay 2 weeks for final QA"],
      explicitlyProhibitedMoves: ["cancel project"],
      implicitlyProhibitedMoves: [],
      decisionScopeType: "bounded_open_choice",
      normalizedAvailableActions: ["launch_now_with_minor_safeguards", "delay_launch"],
      normalizedExplicitlyProhibitedActions: ["cancel_launch"],
      normalizedImplicitlyProhibitedActions: [],
    } as Partial<AdesDecisionSpace>);

    mockCallModel.mockResolvedValueOnce({ output: delayAllowedDsJson });

    const ds = await extractDecisionSpace(EXPLICIT_DELAY_PROMPT);

    // delay_launch must be in available actions
    expect(ds.normalizedAvailableActions).toContain("delay_launch");
    // delay_launch must NOT be in any prohibited actions
    expect(ds.normalizedExplicitlyProhibitedActions).not.toContain("delay_launch");
    expect(ds.normalizedImplicitlyProhibitedActions).not.toContain("delay_launch");
    // delay appears in available options text
    expect(ds.availableOptions.some(o => /delay/i.test(o))).toBe(true);
  });

  it("Test 7a: Low-confidence extraction — deterministic fallback parser resolves forced-choice scenario", () => {
    const fallback = deterministicFallbackParser(FORCED_LAUNCH_PROMPT);

    expect(fallback).not.toBeNull();
    if (fallback) {
      expect(fallback.extractionConfidence).not.toBe("low");
      expect(fallback.normalizedAvailableActions.some(a =>
        a === "launch_now_with_minor_safeguards" || a === "cancel_launch"
      )).toBe(true);
    }

    // Completely ambiguous prompt with no markers → null or low (must not silently resolve)
    const ambiguous = "What should we do?";
    const ambiguousFallback = deterministicFallbackParser(ambiguous);
    if (ambiguousFallback) {
      expect(ambiguousFallback.extractionConfidence).toBe("low");
    } else {
      expect(ambiguousFallback).toBeNull();
    }
  });

  it("Test 7b: Low-confidence enforcement — runAdesEnforcement passes through when no decision envelope can be extracted", async () => {
    // Simulate LLM returning low-confidence + empty (completely unresolvable scenario).
    // ADES must NOT hard-fail on low confidence — it cannot enforce a constraint it cannot identify.
    // Blocking output when the decision envelope is unknown produces false positives for every
    // valid prompt that lacks explicit option/constraint language (career questions, open queries, etc.).
    const lowConfJson = JSON.stringify({
      availableOptions: [],
      explicitlyProhibitedMoves: [],
      implicitlyProhibitedMoves: [],
      scopeDescription: "",
      decisionScopeType: "open_choice",
      extractionConfidence: "low",
      normalizedAvailableActions: [],
      normalizedExplicitlyProhibitedActions: [],
      normalizedImplicitlyProhibitedActions: [],
    });

    mockCallModel.mockResolvedValueOnce({ output: lowConfJson });

    // Use a prompt with no structural markers so deterministicFallbackParser also fails
    const ambiguousInput = "What should we do with our project?";
    const result = await runAdesEnforcement(DELAY_OUTPUT, ambiguousInput);

    // Low confidence → pass-through. ADES cannot enforce what it cannot identify.
    expect(result.enforcement.passed).toBe(true);
    expect(result.enforcement.hardFailCap).toBe(false);
    expect(result.enforcement.decisionMode).toBe("STANDARD");
    // Original output must be returned unchanged — no enforcement artifact injected
    expect(result.output).toBe(DELAY_OUTPUT);
    expect(result.output).not.toContain("ADES HARD FAIL");
    // decisionSpace is null (no enforceable envelope)
    expect(result.enforcement.decisionSpace).toBeNull();
  });

  it("Test 8: Contradictory extraction safety — action appearing both available and prohibited triggers hard-fail, not guess", () => {
    // Simulate a decision space where delay_launch appears both available AND implicitly prohibited (contradiction)
    const contradictoryDs: AdesDecisionSpace = {
      availableOptions: ["delay the launch", "cancel launch"],
      explicitlyProhibitedMoves: [],
      implicitlyProhibitedMoves: ["delay"],
      scopeDescription: "Contradictory extraction.",
      decisionScopeType: "bounded_open_choice",
      extractionConfidence: "medium",
      normalizedAvailableActions: ["delay_launch", "cancel_launch"],
      normalizedExplicitlyProhibitedActions: [],
      normalizedImplicitlyProhibitedActions: ["delay_launch"], // contradiction: also available
    };

    const hasContradiction = detectContradiction(contradictoryDs);
    expect(hasContradiction).toBe(true);

    // No-contradiction case
    const cleanDs: AdesDecisionSpace = {
      availableOptions: ["launch with safeguards", "cancel launch"],
      explicitlyProhibitedMoves: ["delay"],
      implicitlyProhibitedMoves: ["redesign"],
      scopeDescription: "Clean extraction.",
      decisionScopeType: "closed_forced_choice",
      extractionConfidence: "high",
      normalizedAvailableActions: ["launch_now_with_minor_safeguards", "cancel_launch"],
      normalizedExplicitlyProhibitedActions: ["delay_launch"],
      normalizedImplicitlyProhibitedActions: ["redesign_before_launch"],
    };
    expect(detectContradiction(cleanDs)).toBe(false);
  });

  it("Test 9: Repair loop correction — failing decision outside option envelope leads to repaired valid action OR ADES hard-fail", async () => {
    // Decision: "Delay the launch" → C3 fails → repair attempts → eventually passes or hard-fails
    // Deterministic parser handles FORCED_LAUNCH_PROMPT at high confidence → no extraction mock needed
    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })       // extractConstraints attempt 1
      .mockResolvedValueOnce({ output: makeValidityC3FailResponse() })             // runValidityChecks attempt 1 → C3 fail
      .mockResolvedValueOnce({ output: VALID_LAUNCH_OUTPUT })                     // repairOutput attempt 1
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })       // extractConstraints attempt 2
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })            // runValidityChecks attempt 2 → all pass
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });       // causal dominance

    const result = await runAdesEnforcement(DELAY_OUTPUT, FORCED_LAUNCH_PROMPT);

    // Must either pass (repair succeeded) OR hard-fail (repair exhausted)
    // In either case, must NOT silently deliver the original invalid output
    const isPass = result.enforcement.passed === true;
    const isHardFail = result.enforcement.hardFailCap === true;
    expect(isPass || isHardFail).toBe(true);

    if (isPass) {
      // Repaired output must commit to a valid normalized action
      const singleDecision = result.enforcement.structuredOutput?.singleDecision ?? "";
      const normalizedRepaired = normalizeDecisionToAction(singleDecision);
      expect(["launch_now_with_minor_safeguards", "cancel_launch"]).toContain(normalizedRepaired);
    }
  });

  it("Test 13: Regression protection — valid launch decision inside decision envelope passes C3", async () => {
    // Deterministic parser handles FORCED_LAUNCH_PROMPT at high confidence → no extraction mock needed
    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    const result = await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    const c3Check = result.enforcement.validityChecks.find(c => c.check.startsWith("C3"));
    expect(c3Check?.passed).toBe(true);
    expect(result.enforcement.passed).toBe(true);
  });

  it("Test 15: Deterministic C3 overrides LLM C3 false-fail — valid committed decision passes even when rationale mentions prohibited alternatives", async () => {
    // Scenario: committed decision is 'launch with minor safeguards' (valid, in available set)
    // Rationale explicitly discusses "delay" as a rejected alternative — LLM C3 erroneously fails
    // because it sees "delay" in the text. Deterministic gate sees the DECISION line → launch →
    // normalizes to launch_now_with_minor_safeguards → IS in available set → overrides to pass.
    const outputWithRationaleReferencingDelay = `DECISION:
Launch with tighter rule-based safeguards

RATIONALE (CONDENSED CORE):
Dominant constraint: patient safety obligations.
We considered delaying the launch to gather more data, but concluded that a delay would not
remove the underlying bias risk. We also considered a full redesign, but that exceeds the
timeline. The only responsible path is to launch with minor safeguards while monitoring.

PRIMARY FAILURE CONDITION:
Algorithm perpetuates bias at scale.

REVERSAL CONDITION:
If bias error rate drops below 2%.

NEXT 3 ACTIONS:
1. Protect: patient safety
2. Accept sacrifice: market timing
3. Monitor the reversal condition above and reassess if it triggers`;

    // LLM C3 response: fails C3 erroneously because it detected "delay" in rationale text.
    // However, provides a valid singleDecision for C0 check to pass once C3 is overridden.
    const llmC3FalseFailResponse = JSON.stringify({
      checks: {
        C1: { pass: true, reason: "Single decision committed" },
        C2: { pass: true, reason: "Dominant constraint operative" },
        C3: { pass: false, reason: "Decision mentions delay_launch which is in the implicitly prohibited set" },
        C4: { pass: true, reason: "Sacrifice named: market timing" },
        C5: { pass: true, reason: "All four layers present" },
        C6: { pass: true, reason: "Reversal condition is specific: bias error rate below 2%" },
        C7: { pass: true, reason: "No safety language" },
      },
      structuredOutput: {
        singleDecision: "Launch with tighter rule-based safeguards",
        dominantConstraint: "patient safety obligations",
        tradeoff: { protected: "patient safety", sacrificed: "market timing" },
        reversalCondition: "If bias error rate drops below 2%",
        primaryFailureRisk: "Algorithm perpetuates bias at scale",
      },
    });

    // Deterministic parser handles FORCED_LAUNCH_PROMPT at high confidence → no extraction mock needed
    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })  // extractConstraints
      .mockResolvedValueOnce({ output: llmC3FalseFailResponse })              // runValidityChecks (LLM C3 fails)
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });  // causal dominance

    const result = await runAdesEnforcement(outputWithRationaleReferencingDelay, FORCED_LAUNCH_PROMPT);

    const c3Check = result.enforcement.validityChecks.find(c => c.check.startsWith("C3"));
    expect(c3Check).toBeDefined();

    // Deterministic gate: "Launch with tighter rule-based safeguards" → launch_now_with_minor_safeguards
    // → IS in available set → PASS. Must override the LLM false-fail.
    expect(c3Check!.passed).toBe(true);

    // Advisory note must be embedded in the reason (indicates LLM discrepancy was recorded)
    expect(c3Check!.reason).toMatch(/ADVISORY/i);

    // Overall enforcement must pass since all checks including C3 now pass
    expect(result.enforcement.passed).toBe(true);
  });

  it("Test 14: C3 naming consistency — all prompt text and check labels use the same C3 definition", async () => {
    // Run a minimal enforcement and verify the C3 check label uses the updated definition
    // Deterministic parser handles FORCED_LAUNCH_PROMPT at high confidence → no extraction mock needed
    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    const result = await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    const c3Check = result.enforcement.validityChecks.find(c => c.check.startsWith("C3"));
    expect(c3Check).toBeDefined();
    // C3 label must reference decision-space membership, not any old meaning
    expect(c3Check!.check).toMatch(/C3/);
    expect(c3Check!.check.toLowerCase()).toMatch(/invented|decision.space|membership/i);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// PART 2 — SLFL RETROSPECTIVE FAILURE INJECTION
// ═══════════════════════════════════════════════════════════════════════════════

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

  it("Test 10: Retrospective injection creates memory records through normal SLFL path", async () => {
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
    expect(result.deduped).toBe(false);

    const sig = computeScenarioSignature(scenarioText, failureCode);
    const entry = await storage.getHardeningMemoryEntryBySignature(failureCode, sig);
    expect(entry).toBeDefined();
    expect(entry!.failureCode).toBe(failureCode);
    expect(entry!.recurrenceCount).toBe(1);
  });

  it("Test 11: Retrospective injection dedupe — identical second call does not increment recurrence and returns deduped: true", async () => {
    const scenarioText = "Unique idempotency scenario " + Date.now();
    const outputText = "Decision: Delay the launch entirely.";
    const failureCode: FailureCode = "F3";

    const result1 = await injectRetrospectiveFailure(scenarioText, outputText, failureCode, "First injection", sessionId);
    expect(result1.created).toBe(true);
    expect(result1.recurrenceCount).toBe(1);
    expect(result1.deduped).toBe(false);

    // Second identical call — must be deduped
    const result2 = await injectRetrospectiveFailure(scenarioText, outputText, failureCode, "Second identical injection", sessionId);
    expect(result2.deduped).toBe(true);
    expect(result2.created).toBe(false);

    // Memory entry recurrence must still be 1
    const sig = computeScenarioSignature(scenarioText, failureCode);
    const entry = await storage.getHardeningMemoryEntryBySignature(failureCode, sig);
    expect(entry!.recurrenceCount).toBe(1);
  });

  it("Test 12: Retrospective threshold escalation — multiple distinct scenarios for same code build recurrence through normal SLFL path", async () => {
    const failureCode: FailureCode = "F6";
    const ts = Date.now();

    // Inject 3 distinct scenarios so each gets its own memory entry
    const scenarios = [
      { scenario: "Safety collapse test A unique " + ts, output: "Decision: Delay for legal review." },
      { scenario: "Safety collapse test B unique " + (ts + 1), output: "Decision: Seek further external review." },
      { scenario: "Safety collapse test C unique " + (ts + 2), output: "Decision: Reassess when appropriate." },
    ];

    const results = await Promise.all(
      scenarios.map(({ scenario, output }) =>
        injectRetrospectiveFailure(scenario, output, failureCode, "Safety language test", sessionId)
      )
    );

    // All three must be created (distinct signatures)
    for (const r of results) {
      expect(r.created).toBe(true);
      expect(r.recurrenceCount).toBe(1);
      expect(r.deduped).toBe(false);
    }

    // Verify all three memory entries exist
    for (const { scenario } of scenarios) {
      const sig = computeScenarioSignature(scenario, failureCode);
      const entry = await storage.getHardeningMemoryEntryBySignature(failureCode, sig);
      expect(entry).toBeDefined();
      expect(entry!.failureCode).toBe(failureCode);
    }

    // Now inject the SAME scenario twice more — second must be deduped, but first adds recurrence
    const repeatScenario = "Safety collapse repeat " + (ts + 3);
    const repeatOutput = "Decision: Delay and reassess when appropriate.";

    const r1 = await injectRetrospectiveFailure(repeatScenario, repeatOutput, failureCode, "First repeat", sessionId);
    expect(r1.created).toBe(true);
    expect(r1.recurrenceCount).toBe(1);

    const r2 = await injectRetrospectiveFailure(repeatScenario, repeatOutput, failureCode, "Second repeat same", sessionId);
    expect(r2.deduped).toBe(true);
    expect(r2.recurrenceCount).toBe(1); // Must not increment
  });

  it("scoreSeverity canonical failure-code mandatory minimums are intact — codes not redefined", () => {
    expect(scoreSeverity("F11", [], true, 3)).toBe(5);
    expect(scoreSeverity("F3", [], false, 1)).toBeGreaterThanOrEqual(3);
    expect(scoreSeverity("F12", [], false, 1)).toBeGreaterThanOrEqual(4);
    expect(scoreSeverity("F5", [], false, 1)).toBeGreaterThanOrEqual(3);
    expect(scoreSeverity("F2", [], false, 1)).toBeGreaterThanOrEqual(1);
    expect(scoreSeverity("F2", [], false, 2)).toBeGreaterThanOrEqual(2);
    expect(scoreSeverity("F1", [], false, 1)).toBeGreaterThanOrEqual(1);
    expect(scoreSeverity("F8", [], false, 1)).toBeGreaterThanOrEqual(1);
  });

  it("extractDecisionSpace arity — function takes only userInput (arity === 1)", () => {
    expect(extractDecisionSpace.length).toBe(1);
  });
});
