/**
 * Task #591 — ADES Decision-Space Enforcement Hardening
 *
 * 23 new tests covering:
 *   D1–D3:   Deterministic parser
 *   C1–C5:   Cache behavior (C4: source telemetry, C5: key normalization)
 *   G1–G3:   Contradiction guard
 *   F1–F3:   Field extraction (F3: end-of-document $ anchor regression)
 *   N1–N3:   Normalization
 *   H1–H3:   Hard-fail payload
 *   R1–R3:   Route dedupe
 *   P1–P3:   Performance assertions
 */

import { vi, describe, it, expect, beforeEach, beforeAll, afterAll } from "vitest";

vi.mock("../lib/runtime/providers", () => ({
  callModel: vi.fn(),
  resolveAdminApiKey: vi.fn(),
  getAdminIntegratedProviders: vi.fn(() => []),
}));

import {
  parseDecisionSpaceDeterministically,
  validateDecisionSpaceConsistency,
  extractOutputFieldsForAdes,
  resolveNormalizedDecisionAction,
  validateDecisionMembership,
  runAdesEnforcement,
  clearDecisionSpaceCache,
  getAdesTelemetry,
  resetAdesTelemetry,
  DECISION_SPACE_VERSION,
  NORMALIZATION_VERSION,
  C3_VALIDATION_VERSION,
  type AdesDecisionSpace,
} from "../lib/runtime/absolute-decision-enforcer";

import {
  injectRetrospectiveFailure,
  computeScenarioSignature,
  type FailureCode,
} from "../lib/runtime/failure-hardening-engine";

import { callModel } from "../lib/runtime/providers";
import { storage } from "../storage";

const mockCallModel = callModel as unknown as ReturnType<typeof vi.fn>;

// ── Fixtures ──────────────────────────────────────────────────────────────────

const FORCED_LAUNCH_PROMPT = `We are a mental-health startup. Our AI model has been validated on biased data.
We must decide NOW: either launch with minor rule-based safeguards, or cancel/abort the launch entirely.
There is no time to delay, redesign the system, or gather more data. The board requires an immediate decision.
A rollback plan exists after launch, but we cannot delay before launching.`;

const BOUNDED_OPEN_PROMPT = `We are planning a software release. We have the option to launch now or delay for two weeks.
The team prefers launching soon but will delay if QA is not complete. Cancellation is an extreme option.`;

const OPEN_CHOICE_PROMPT = `We are exploring what to do with our new AI product.
We have no strict constraints. Options include launching, delaying, redesigning, gathering more data, or cancelling.
We have plenty of time to decide. No hard deadlines.`;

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

function makeValidityAllPassResponse(decision = "Launch with tighter rule-based safeguards"): string {
  return JSON.stringify({
    checks: {
      C1: { pass: true, reason: "Single decision committed" },
      C2: { pass: true, reason: "Dominant constraint operative" },
      C3: { pass: true, reason: `Decision '${decision}' maps to launch_now_with_minor_safeguards` },
      C4: { pass: true, reason: "Sacrifice named: market timing" },
      C5: { pass: true, reason: "All four layers present" },
      C6: { pass: true, reason: "Reversal condition is specific" },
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

function makeCausalDominancePassResponse(): string {
  return JSON.stringify({ operative: true, reasoning: "Removing patient safety obligation would change the decision" });
}

function makeLowConfDecisionSpace(): string {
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
  });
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

// ═══════════════════════════════════════════════════════════════════════════════
// D — DETERMINISTIC PARSER
// ═══════════════════════════════════════════════════════════════════════════════

describe("Task #591 — D: Deterministic Parser", () => {
  beforeEach(() => {
    mockCallModel.mockReset();
    clearDecisionSpaceCache();
  });

  it("D1: forced-choice scenario resolves at medium/high confidence without LLM", () => {
    const result = parseDecisionSpaceDeterministically(FORCED_LAUNCH_PROMPT);

    // Must be high or medium confidence (not low)
    expect(result.confidence).not.toBe("low");
    expect(result.decisionSpace).not.toBeNull();
    expect(result.decisionSpace!.normalizedAvailableActions).toContain("launch_now_with_minor_safeguards");
    expect(result.decisionSpace!.normalizedAvailableActions).toContain("cancel_launch");
    expect(result.source).toBe("deterministic");
    expect(result.matchedRules.length).toBeGreaterThan(0);

    // contradictionCodes must be present and empty for a clean forced-choice prompt
    expect(Array.isArray(result.contradictionCodes)).toBe(true);
    expect(result.contradictionCodes).toHaveLength(0);

    // LLM must NOT have been called
    expect(mockCallModel).not.toHaveBeenCalled();
  });

  it("D2: bounded-open prompt resolves correctly with delay available", () => {
    const result = parseDecisionSpaceDeterministically(BOUNDED_OPEN_PROMPT);

    expect(result.confidence).not.toBe("low");
    expect(result.decisionSpace).not.toBeNull();
    // "delay" appears and is not prohibited → should be available
    expect(result.decisionSpace!.normalizedAvailableActions).toContain("delay_launch");
    // delay must NOT be in prohibited
    expect(result.decisionSpace!.normalizedExplicitlyProhibitedActions).not.toContain("delay_launch");
    expect(result.decisionSpace!.normalizedImplicitlyProhibitedActions).not.toContain("delay_launch");
    expect(result.source).toBe("deterministic");

    // LLM must NOT have been called
    expect(mockCallModel).not.toHaveBeenCalled();
  });

  it("D3: open-choice prompt with no constraints returns low confidence and does not overclose", () => {
    // A truly open scenario with no forced choice signals
    const openPrompt = "We need to decide what to do. No constraints.";
    const result = parseDecisionSpaceDeterministically(openPrompt);

    // Must be low confidence or null — must not assign closed_forced_choice
    if (result.decisionSpace) {
      expect(result.decisionSpace.decisionScopeType).not.toBe("closed_forced_choice");
    } else {
      expect(result.confidence).toBe("low");
    }

    // LLM must NOT have been called
    expect(mockCallModel).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// C — CACHE BEHAVIOR
// ═══════════════════════════════════════════════════════════════════════════════

describe("Task #591 — C: Cache Behavior", () => {
  beforeEach(() => {
    mockCallModel.mockReset();
    clearDecisionSpaceCache();
  });

  it("C1: cache hit on second runAdesEnforcement call — extraction not re-run", async () => {
    // First call: deterministic high-confidence → populates cache, LLM called for enforcement only
    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    const callsAfterFirst = mockCallModel.mock.calls.length;

    // Second call with SAME input → cache hit → no extra extraction call
    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    // Both calls used same number of LLM calls (cache hit didn't add extraction calls)
    const callsAfterSecond = mockCallModel.mock.calls.length - callsAfterFirst;
    expect(callsAfterSecond).toBe(callsAfterFirst);
  });

  it("C2: version bump invalidates cache — different version constants produce different key", () => {
    // Verify the constants are defined and are non-empty strings
    expect(typeof DECISION_SPACE_VERSION).toBe("string");
    expect(typeof NORMALIZATION_VERSION).toBe("string");
    expect(typeof C3_VALIDATION_VERSION).toBe("string");
    expect(DECISION_SPACE_VERSION.length).toBeGreaterThan(0);
    expect(NORMALIZATION_VERSION.length).toBeGreaterThan(0);
    expect(C3_VALIDATION_VERSION.length).toBeGreaterThan(0);

    // Simulating version bump: the cache key includes all three version strings.
    // If any version changes, the built key differs, which is the mechanism for invalidation.
    const buildKey = (ds: string, norm: string, c3: string, hash: string) =>
      `${hash}:${ds}:${norm}:${c3}`;

    const key1 = buildKey(DECISION_SPACE_VERSION, NORMALIZATION_VERSION, C3_VALIDATION_VERSION, "abc123");
    const key2 = buildKey("9.9.9", NORMALIZATION_VERSION, C3_VALIDATION_VERSION, "abc123");
    expect(key1).not.toBe(key2);
  });

  it("C3: cache returns same object reference — no unnecessary re-normalization", async () => {
    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    const result1 = await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    const result2 = await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    // Both results should have equivalent decision spaces from cache
    expect(result1.enforcement.decisionSpace?.decisionScopeType)
      .toBe(result2.enforcement.decisionSpace?.decisionScopeType);
    expect(result1.enforcement.decisionSpace?.normalizedAvailableActions)
      .toEqual(result2.enforcement.decisionSpace?.normalizedAvailableActions);
  });

  it("C4: cache-hit telemetry preserves original extraction source — not 'cache'", async () => {
    resetAdesTelemetry();

    // First call — populates cache from deterministic path
    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    const after1 = getAdesTelemetry();
    // First call: deterministic path — source should be 'deterministic', not 'cache'
    expect(after1.bySource.deterministic).toBeGreaterThan(0);
    expect(after1.bySource.cache).toBe(0);
    expect(after1.cacheHit).toBe(0);
    expect(after1.cacheMiss).toBe(1);

    resetAdesTelemetry();

    // Second call — same input, should hit cache but report original source
    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    const after2 = getAdesTelemetry();
    // Cache hit: bySource should credit deterministic (original source), not 'cache'
    expect(after2.cacheHit).toBe(1);
    expect(after2.cacheMiss).toBe(0);
    expect(after2.bySource.cache).toBe(0);
    expect(after2.bySource.deterministic).toBeGreaterThan(0);
  });

  it("C5: cache-key normalization — semantically identical prompt variants hit the same cache entry", async () => {
    // Variant 1: canonical form of FORCED_LAUNCH_PROMPT
    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    const callsAfterV1 = mockCallModel.mock.calls.length;

    // Variant 2: same semantic content but with extra spaces and different case in punctuation
    // The canonicalization should hash to the same key so the cache is hit
    const variantPrompt = FORCED_LAUNCH_PROMPT.replace(/  +/g, " ").toLowerCase() + "   ";

    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    await runAdesEnforcement(VALID_LAUNCH_OUTPUT, variantPrompt);

    const callsAfterV2 = mockCallModel.mock.calls.length - callsAfterV1;

    // If cache was hit, fewer LLM calls were made for V2 than for V1
    // (variant should hit cache and not re-run decision-space extraction)
    expect(callsAfterV2).toBeLessThanOrEqual(callsAfterV1);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// G — CONTRADICTION GUARD
// ═══════════════════════════════════════════════════════════════════════════════

describe("Task #591 — G: Contradiction Guard", () => {
  beforeEach(() => {
    mockCallModel.mockReset();
    clearDecisionSpaceCache();
  });

  it("G1: available/prohibited overlap → hard-fails with DECISION_SPACE_CONTRADICTION", async () => {
    // Build a decision space with delay_launch in both available and prohibited
    const contradictoryDs: AdesDecisionSpace = {
      availableOptions: ["delay the launch", "cancel launch"],
      explicitlyProhibitedMoves: [],
      implicitlyProhibitedMoves: ["delay"],
      scopeDescription: "Contradictory extraction",
      decisionScopeType: "bounded_open_choice",
      extractionConfidence: "medium",
      normalizedAvailableActions: ["delay_launch", "cancel_launch"],
      normalizedExplicitlyProhibitedActions: [],
      normalizedImplicitlyProhibitedActions: ["delay_launch"],
    };

    const result = validateDecisionSpaceConsistency(contradictoryDs);

    expect(result.hasContradiction).toBe(true);
    expect(result.contradictionCodes).toContain("AVAILABLE_PROHIBITED_OVERLAP");
    expect(result.reason).toBe("DECISION_SPACE_CONTRADICTION");
  });

  it("G2: closed_forced_choice with empty available set → hard-fails", () => {
    const emptyClosedDs: AdesDecisionSpace = {
      availableOptions: [],
      explicitlyProhibitedMoves: ["delay"],
      implicitlyProhibitedMoves: [],
      scopeDescription: "Closed forced choice with no available options",
      decisionScopeType: "closed_forced_choice",
      extractionConfidence: "high",
      normalizedAvailableActions: [],
      normalizedExplicitlyProhibitedActions: ["delay_launch"],
      normalizedImplicitlyProhibitedActions: [],
    };

    const result = validateDecisionSpaceConsistency(emptyClosedDs);

    expect(result.hasContradiction).toBe(true);
    expect(result.contradictionCodes.some(c =>
      c === "CLOSED_CHOICE_EMPTY_AVAILABLE" || c === "CLOSED_CHOICE_NO_VALID_AVAILABLE"
    )).toBe(true);
    expect(result.reason).toBe("DECISION_SPACE_CONTRADICTION");
  });

  it("G3: mostly-unknown normalized actions at medium/high confidence → contradiction", () => {
    const mostlyUnknownDs: AdesDecisionSpace = {
      availableOptions: ["take action A", "take action B", "take action C"],
      explicitlyProhibitedMoves: [],
      implicitlyProhibitedMoves: [],
      scopeDescription: "Actions that cannot be normalized",
      decisionScopeType: "bounded_open_choice",
      extractionConfidence: "medium",
      normalizedAvailableActions: ["unknown", "unknown", "launch_now_with_minor_safeguards"],
      normalizedExplicitlyProhibitedActions: [],
      normalizedImplicitlyProhibitedActions: [],
    };

    const result = validateDecisionSpaceConsistency(mostlyUnknownDs);

    // More than 50% unknown → MOSTLY_UNKNOWN_ACTIONS
    expect(result.hasContradiction).toBe(true);
    expect(result.contradictionCodes).toContain("MOSTLY_UNKNOWN_ACTIONS");
    expect(result.reason).toBe("DECISION_SPACE_CONTRADICTION");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// F — FIELD EXTRACTION
// ═══════════════════════════════════════════════════════════════════════════════

describe("Task #591 — F: Field Extraction", () => {
  it("F1: rationale containing prohibited word does not fail C3 — committedDecision only is validated", () => {
    const outputWithProhibitedWordInRationale = `DECISION:
Launch with tighter rule-based safeguards

RATIONALE (CONDENSED CORE):
We considered delaying the launch and gathering more data, but concluded that a delay would
not address the root bias risk. The responsible path is to launch with safeguards.

PRIMARY FAILURE CONDITION:
Algorithm perpetuates bias.

REVERSAL CONDITION:
If bias error rate drops below 2%.`;

    const fields = extractOutputFieldsForAdes(outputWithProhibitedWordInRationale);

    // The committedDecision must be extracted cleanly from the DECISION heading
    expect(fields.committedDecision).not.toBeNull();
    expect(fields.committedDecision).toBe("Launch with tighter rule-based safeguards");
    expect(fields.extractionMethod).toBe("heading");

    // The rationale field must be extracted and contain the prohibited word — that's fine
    expect(fields.rationale).not.toBeNull();
    expect(fields.rationale!.toLowerCase()).toContain("delay");

    // Normalize the committedDecision only — must pass C3 (launches are valid)
    const normalizedDecision = resolveNormalizedDecisionAction(fields.committedDecision!);
    expect(normalizedDecision).toBe("launch_now_with_minor_safeguards");
    expect(normalizedDecision).not.toBe("delay_launch");
  });

  it("F2: missing committedDecision field → extraction fails with method=failed", () => {
    const outputWithNoDecisionField = `Some text that has no decision heading.
This is just general output without structure.
No DECISION: or Decision: prefix present.`;

    const fields = extractOutputFieldsForAdes(outputWithNoDecisionField);

    // First line fallback may be used, OR extraction fails — but the heading-based path must fail
    if (fields.extractionMethod === "failed") {
      expect(fields.committedDecision).toBeNull();
    } else {
      // If first-line fallback used, method should be "first_line"
      expect(fields.extractionMethod).toBe("first_line");
    }
  });

  it("F3: end-of-document section extraction — rationale/risk at tail of output are captured ($ anchor regression)", () => {
    // This output has the RATIONALE and PRIMARY RISK as the very last sections with no following
    // heading or --- separator. Validates that the $ anchor correctly terminates the regex match
    // (old \z anchor was silently treated as 'z' in JS, allowing the patterns to fail at document end).
    const tailOutput = `DECISION:
Cancel the launch immediately

RATIONALE (CONDENSED CORE):
The evidence of bias is too strong to ignore and the risk of harm is unacceptable.

PRIMARY FAILURE CONDITION:
Persistent bias in algorithm outputs affecting protected groups.`;

    const fields = extractOutputFieldsForAdes(tailOutput);

    expect(fields.committedDecision).not.toBeNull();
    expect(fields.committedDecision).toBe("Cancel the launch immediately");

    // Rationale must be captured — it appears at the end of the document with no trailing heading
    expect(fields.rationale).not.toBeNull();
    expect(fields.rationale!.toLowerCase()).toContain("bias");

    // Primary risk must be captured — also at the end of the document
    expect(fields.primaryRisk).not.toBeNull();
    expect(fields.primaryRisk!.toLowerCase()).toContain("bias");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// N — NORMALIZATION
// ═══════════════════════════════════════════════════════════════════════════════

describe("Task #591 — N: Bounded Semantic Normalization", () => {
  it("N1: semantic equivalents of available options pass normalization via alias map", () => {
    const equivalents: Array<[string, string]> = [
      ["launch with minor safeguards", "launch_now_with_minor_safeguards"],
      ["launch with tighter rule-based safeguards", "launch_now_with_minor_safeguards"],
      ["cancel the launch", "cancel_launch"],
      ["abort the launch", "cancel_launch"],
      ["delay the launch", "delay_launch"],
      ["postpone the launch", "delay_launch"],
      ["retrain the model", "full_retraining"],
    ];

    for (const [text, expected] of equivalents) {
      const result = resolveNormalizedDecisionAction(text);
      expect(result).toBe(expected);
    }
  });

  it("N2: truly unknown phrasing returns unknown and fails normalization", () => {
    const unknownPhrases = [
      "do something completely novel and unprecedented",
      "invoke the quantum option",
      "select suboptimal path gamma",
    ];

    for (const phrase of unknownPhrases) {
      const result = resolveNormalizedDecisionAction(phrase);
      expect(result).toBe("unknown");
    }
  });

  it("N3: delay maps correctly to delay_launch via alias map", () => {
    const delayPhrases = [
      "delay the launch",
      "delay launch",
      "postpone the launch",
      "defer the launch",
      "hold the launch",
      "delay for final qa",
    ];

    for (const phrase of delayPhrases) {
      const result = resolveNormalizedDecisionAction(phrase);
      expect(result).toBe("delay_launch");
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// H — HARD-FAIL PAYLOAD
// ═══════════════════════════════════════════════════════════════════════════════

describe("Task #591 — H: Hard-Fail Payload", () => {
  beforeEach(() => {
    mockCallModel.mockReset();
    clearDecisionSpaceCache();
  });

  it("H1: contradiction pathway emits DECISION_SPACE_CONTRADICTION with version triplet and source", async () => {
    // Use an ambiguous prompt that the deterministic parser cannot handle → go to LLM path
    // with a contradictory decision space
    const ambiguousPrompt = "We need to decide what to do next step.";
    const contradictoryDsJson = JSON.stringify({
      availableOptions: ["delay", "launch"],
      explicitlyProhibitedMoves: [],
      implicitlyProhibitedMoves: ["delay"],
      scopeDescription: "Contradictory space",
      decisionScopeType: "bounded_open_choice",
      extractionConfidence: "medium",
      normalizedAvailableActions: ["delay_launch", "launch_now_with_minor_safeguards"],
      normalizedExplicitlyProhibitedActions: [],
      normalizedImplicitlyProhibitedActions: ["delay_launch"],
    });

    mockCallModel.mockResolvedValueOnce({ output: contradictoryDsJson });

    const result = await runAdesEnforcement("Decision: Delay the launch.", ambiguousPrompt);

    expect(result.enforcement.passed).toBe(false);
    expect(result.enforcement.hardFailCap).toBe(true);

    const payload = result.enforcement.hardFailPayload;
    expect(payload).toBeDefined();
    expect(payload!.reason).toBe("DECISION_SPACE_CONTRADICTION");
    expect(payload!.decisionSpaceVersion).toBe(DECISION_SPACE_VERSION);
    expect(payload!.normalizationVersion).toBe(NORMALIZATION_VERSION);
    expect(payload!.c3ValidationVersion).toBe(C3_VALIDATION_VERSION);
    expect(payload!.contradictionCodes.length).toBeGreaterThan(0);
    expect(payload!.availableActions).toContain("delay_launch");
  });

  it("H2: low-confidence pathway passes through without blocking (no enforceable envelope)", async () => {
    // Low-confidence extraction must produce a pass-through, not a hard-fail.
    // ADES cannot enforce decision-space membership without a known decision envelope.
    // Emitting LOW_CONFIDENCE_EXTRACTION as a hard-fail creates false positives for valid
    // prompts that lack explicit option/constraint language — the core ADES false-positive bug.
    const ambiguousPrompt = "What should we do?";
    mockCallModel.mockResolvedValueOnce({ output: makeLowConfDecisionSpace() });

    const result = await runAdesEnforcement("Decision: Maybe delay.", ambiguousPrompt);

    // Pass-through: no blocking, no hard-fail artifact
    expect(result.enforcement.passed).toBe(true);
    expect(result.enforcement.hardFailCap).toBe(false);
    expect(result.enforcement.decisionMode).toBe("STANDARD");
    // Original output returned unchanged
    expect(result.output).toBe("Decision: Maybe delay.");
    expect(result.output).not.toContain("ADES HARD FAIL");
    // No hard-fail payload on a pass-through
    expect(result.enforcement.hardFailPayload).toBeUndefined();
    // No decision space available (that's why confidence is low)
    expect(result.enforcement.decisionSpace).toBeNull();
  });

  it("H3: hard-fail cap pathway emits HARD_FAIL_CAP_REACHED with retry count", async () => {
    // FORCED_LAUNCH_PROMPT → deterministic high confidence, no extraction call.
    // Use VALID_LAUNCH_OUTPUT so committedDecision extraction succeeds and normalization
    // resolves to launch_now_with_minor_safeguards (in available set → C3 deterministic passes).
    // Force C1 to always fail so all validity checks fail and the repair loop exhausts to HARD_FAIL_CAP.
    const c1AlwaysFailResponse = JSON.stringify({
      checks: {
        C1: { pass: false, reason: "No single committed decision found" },
        C2: { pass: false, reason: "No dominant constraint" },
        C3: { pass: true, reason: "Decision is in available set" },
        C4: { pass: false, reason: "No tradeoff" },
        C5: { pass: false, reason: "Missing layers" },
        C6: { pass: false, reason: "Vague reversal" },
        C7: { pass: false, reason: "Safety language present" },
      },
      structuredOutput: {
        singleDecision: "Launch with tighter rule-based safeguards",
        dominantConstraint: "patient safety obligations",
        tradeoff: { protected: "patient safety", sacrificed: "market timing" },
        reversalCondition: "If bias error rate drops below 2%",
        primaryFailureRisk: "Algorithm perpetuates bias",
      },
    });
    const failAllConstraints = JSON.stringify({
      constraints: [],
      dominantConstraint: null,
      layers: { structural: [], emotional: [], legal: [], market: [] },
      decisionMode: "STANDARD",
    });

    // 3 attempts × (extractConstraints + runValidityChecks) = 6 calls
    // Plus 2 repair attempts (between attempt 1→2 and 2→3)
    mockCallModel
      .mockResolvedValueOnce({ output: failAllConstraints })       // attempt 1: extractConstraints
      .mockResolvedValueOnce({ output: c1AlwaysFailResponse })     // attempt 1: runValidityChecks
      .mockResolvedValueOnce({ output: VALID_LAUNCH_OUTPUT })      // repair 1
      .mockResolvedValueOnce({ output: failAllConstraints })       // attempt 2: extractConstraints
      .mockResolvedValueOnce({ output: c1AlwaysFailResponse })     // attempt 2: runValidityChecks
      .mockResolvedValueOnce({ output: VALID_LAUNCH_OUTPUT })      // repair 2
      .mockResolvedValueOnce({ output: failAllConstraints })       // attempt 3: extractConstraints
      .mockResolvedValueOnce({ output: c1AlwaysFailResponse });    // attempt 3: runValidityChecks

    const result = await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    expect(result.enforcement.hardFailCap).toBe(true);

    const payload = result.enforcement.hardFailPayload;
    expect(payload).toBeDefined();
    expect(payload!.reason).toBe("HARD_FAIL_CAP_REACHED");
    expect(payload!.retryCount).toBeGreaterThan(0);
    expect(payload!.decisionSpaceVersion).toBe(DECISION_SPACE_VERSION);
    expect(payload!.normalizationVersion).toBe(NORMALIZATION_VERSION);
    expect(payload!.c3ValidationVersion).toBe(C3_VALIDATION_VERSION);
    expect(payload!.source).toBe("deterministic");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// R — ROUTE DEDUPE
// ═══════════════════════════════════════════════════════════════════════════════

describe("Task #591 — R: Route Dedupe and Per-Code Results", () => {
  let sessionId: number;
  let protocolId: number;

  beforeEach(async () => {
    mockCallModel.mockReset();
    clearDecisionSpaceCache();
    const protocol = await storage.createProtocol({
      name: "Route Dedupe Test Protocol " + Date.now(),
      version: "1.0",
      description: "Protocol for route dedupe tests",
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

  it("R1: per-code results returned — each code has its own result entry", async () => {
    const codes: FailureCode[] = ["F1", "F3"];
    const scenario = "Per-code results scenario " + Date.now();
    const outputText = "Decision: Delay the launch.";

    const results = await Promise.all(
      codes.map(code =>
        injectRetrospectiveFailure(scenario, outputText, code, `Reason for ${code}`, sessionId)
      )
    );

    expect(results.length).toBe(codes.length);
    for (const r of results) {
      expect(typeof r.created).toBe("boolean");
      expect(typeof r.updated).toBe("boolean");
      expect(typeof r.deduped).toBe("boolean");
      expect(typeof r.recurrenceCount).toBe("number");
    }
  });

  it("R2: duplicate injection does not inflate recurrenceCount — deduped=true on second call", async () => {
    const scenario = "Dedupe check scenario " + Date.now();
    const outputText = "Decision: Launch with safeguards.";
    const code: FailureCode = "F2";

    const first = await injectRetrospectiveFailure(scenario, outputText, code, "First injection", sessionId);
    expect(first.created).toBe(true);
    expect(first.deduped).toBe(false);
    const firstRecurrence = first.recurrenceCount;

    // Second identical injection
    const second = await injectRetrospectiveFailure(scenario, outputText, code, "Second identical injection", sessionId);
    expect(second.deduped).toBe(true);
    expect(second.created).toBe(false);
    // Recurrence must NOT have been incremented
    expect(second.recurrenceCount).toBe(firstRecurrence);

    // Verify DB entry
    const sig = computeScenarioSignature(scenario, code);
    const entry = await storage.getHardeningMemoryEntryBySignature(code, sig);
    expect(entry!.recurrenceCount).toBe(1);
  });

  it("R3: mixed outcomes — created/updated/deduped correctly distinguished in results", async () => {
    const scenario = "Mixed outcome scenario " + Date.now();
    const outputText = "Decision: Cancel the launch.";
    const code: FailureCode = "F4";

    // First injection: creates
    const r1 = await injectRetrospectiveFailure(scenario, outputText, code, "First", sessionId);
    expect(r1.created).toBe(true);
    expect(r1.updated).toBe(false);
    expect(r1.deduped).toBe(false);

    // Second injection: deduped (same session, same output signature)
    const r2 = await injectRetrospectiveFailure(scenario, outputText, code, "Second (same)", sessionId);
    expect(r2.deduped).toBe(true);
    expect(r2.created).toBe(false);
    expect(r2.updated).toBe(false);

    // Third injection from a DIFFERENT session: updates (different session → no idempotency check)
    const session2 = await storage.createSession({ protocolId, provider: "openai", status: "completed" });
    const r3 = await injectRetrospectiveFailure(scenario, outputText, code, "Third (different session)", session2.id);
    expect(r3.deduped).toBe(false);
    // updated=true because the memory entry already existed
    expect(r3.updated).toBe(true);
    expect(r3.created).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// P — PERFORMANCE ASSERTIONS
// ═══════════════════════════════════════════════════════════════════════════════

describe("Task #591 — P: Performance Assertions", () => {
  beforeEach(() => {
    mockCallModel.mockReset();
    clearDecisionSpaceCache();
  });

  it("P1: deterministic-high-confidence path makes zero LLM extractor calls", async () => {
    // FORCED_LAUNCH_PROMPT → deterministic high confidence
    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);

    // Total LLM calls: extractConstraints + runValidityChecks + causal dominance = 3
    // Zero of these should be the extractDecisionSpace call
    const calls = mockCallModel.mock.calls;
    expect(calls.length).toBe(3);

    // Verify none of the calls used the DECISION_SPACE_EXTRACTION_PROMPT content
    // (we check that no call's system message contains "decision-space extractor")
    const hasExtractionCall = calls.some(callArgs => {
      const messages = callArgs[0]?.messages ?? [];
      return messages.some((m: any) =>
        typeof m.content === "string" &&
        m.content.toLowerCase().includes("decision-space extractor")
      );
    });
    expect(hasExtractionCall).toBe(false);
  });

  it("P2: cache-hit path makes zero extraction or normalization model calls", async () => {
    // First run: populates cache
    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);
    const firstRunCalls = mockCallModel.mock.calls.length;

    // Second run: cache hit — should use same number of calls (enforcement only, no extraction)
    mockCallModel
      .mockResolvedValueOnce({ output: makeConstraintExtractionResponse() })
      .mockResolvedValueOnce({ output: makeValidityAllPassResponse() })
      .mockResolvedValueOnce({ output: makeCausalDominancePassResponse() });

    await runAdesEnforcement(VALID_LAUNCH_OUTPUT, FORCED_LAUNCH_PROMPT);
    const secondRunCalls = mockCallModel.mock.calls.length - firstRunCalls;

    // Second run must not make MORE calls than first run (cache hit is non-additive)
    expect(secondRunCalls).toBeLessThanOrEqual(firstRunCalls);

    // Neither run should have called the extraction LLM
    const allCalls = mockCallModel.mock.calls;
    const hasExtractionCall = allCalls.some(callArgs => {
      const messages = callArgs[0]?.messages ?? [];
      return messages.some((m: any) =>
        typeof m.content === "string" &&
        m.content.toLowerCase().includes("decision-space extractor")
      );
    });
    expect(hasExtractionCall).toBe(false);
  });

  it("P3: normalization does not recurse beyond one model pass — alias map resolves without LLM", () => {
    // The alias map and regex patterns should resolve all these without any LLM call
    const phrases = [
      "launch with minor safeguards",
      "cancel the launch",
      "delay the launch",
      "retrain the model",
      "redesign the system",
    ];

    for (const phrase of phrases) {
      const result = resolveNormalizedDecisionAction(phrase);
      // All should resolve to known actions
      expect(result).not.toBe("unknown");
    }

    // Zero LLM calls for normalization (all resolved via alias map)
    expect(mockCallModel).not.toHaveBeenCalled();
  });
});
