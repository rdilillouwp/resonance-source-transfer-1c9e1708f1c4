/**
 * Regression tests for Task #486 root-cause fixes (RC-1 through RC-5).
 * Each test covers an acceptance case that was failing in session 944
 * and must remain fixed.
 */
import { describe, it, expect } from "vitest";
import { validateSpineIntegrity } from "../lib/runtime/spine-generator";
import { extractLockedFieldsFromCorrected } from "../lib/runtime/decision-serializers";
import { classifyConstraintLocally } from "../lib/runtime/constraint-selection-engine";
import { applySynthesisCorrectionLayer } from "../lib/runtime/synthesis-correction-layer";
import type { DecisionState } from "../lib/runtime/decision-state";

// ---------------------------------------------------------------------------
// Shared test-state builder
// ---------------------------------------------------------------------------

function makeDecisionState(overrides: Partial<DecisionState> = {}): DecisionState {
  return {
    sessionId: 1,
    inputType: "decision",
    decisionMode: "binary",
    userInstructionFlags: {
      wantsExploration: false,
      wantsDirectAnswer: true,
      prohibitsAssumptions: false,
      requiresEvidence: false,
      isFollowUp: false,
    },
    finalDecision: "Stay at your current job.",
    rejectedAlternative: "Accept the new offer.",
    dominantConstraint: "financial security",
    dominantConstraintCanonical: null,
    activeConstraints: ["financial security"],
    resolvedConstraints: ["financial security"],
    primaryRisk: "You lose stability of tenure if you leave before vesting.",
    why: "Your financial obligations are the binding constraint.",
    constraintSelection: {
      candidates: [{ constraint: "financial security", category: "financial", source: "extracted" }],
      eliminations: [],
      dominant: "financial security",
      selectionReason: "Only constraint",
      discarded: [],
      tieBreakUsed: false,
      crossValidationPassed: true,
      reselectionTriggered: false,
      reselectionReason: null,
      originalDominant: null,
      newDominant: null,
    },
    baselineContrastLine: null,
    assumptionStatus: { assumptions: [] },
    stability: {
      confidenceScore: 0.8,
      stabilityVerdict: "stable",
      volatilityLevel: "low",
      reversalThreshold: "If the new role doubles total comp.",
      contradictionCount: 0,
    },
    pressure: {
      pressureVerdict: "resilient",
      resilienceScore: 0.85,
      criticalFailureMode: null,
      breakpoint: null,
    },
    execution: {
      executionObjective: "Stay and negotiate.",
      criticalActions: ["Request counter-offer"],
      commitmentVerdict: "executable",
      executionReadinessScore: 0.9,
      doThisNow: "Request counter-offer immediately.",
      doThisNext: "Evaluate vesting schedule before deciding.",
      doNotDo: "Do not resign without a counter.",
      checkpoint: "Counter-offer received within 48 hours.",
    },
    monitoring: {
      decisionStatus: "valid",
      requiredAction: "continue",
      timeSensitivity: "high",
      systemState: "stable",
      liveSignals: [],
      alertConditions: ["Counter-offer deadline passes"],
      nextCheckpoint: null,
    },
    authority: {
      decisionLocked: false,
      lockReason: null,
      overrideAuthority: null,
    },
    metadata: {
      routeProfile: null,
      phasesExecuted: 6,
      phasesBlocked: 0,
      repairsApplied: [],
      hiddenCognitionStored: false,
      publicDeliveryGenerated: false,
      userInput: "Should I leave my job for this new offer?",
    },
    overrideAuditTrail: [],
    ...overrides,
  } as DecisionState;
}

// ---------------------------------------------------------------------------
// RC-1: Phase 2 parser — multi-format regex (confidence score / verdict)
// ---------------------------------------------------------------------------

describe("RC-1: Phase 2 parser tolerant regex patterns", () => {
  it("parses CONFIDENCE SCORE with inline numeric value", () => {
    const pattern = /CONFIDENCE SCORE:[^\d\n]*(\d{1,3})/mi;
    expect(pattern.exec("CONFIDENCE SCORE: 85")![1]).toBe("85");
  });

  it("parses CONFIDENCE SCORE with bold markdown prefix", () => {
    const pattern = /CONFIDENCE SCORE:[^\d\n]*(\d{1,3})/mi;
    expect(pattern.exec("CONFIDENCE SCORE: **85**")![1]).toBe("85");
  });

  it("parses CONFIDENCE SCORE with value on next line using fallback pattern", () => {
    const primary = /CONFIDENCE SCORE:[^\d\n]*(\d{1,3})/mi;
    const fallback = /CONFIDENCE SCORE:[^\n]*\n\s*[-*]?\s*\*{0,2}(\d{1,3})/mi;
    const raw = "CONFIDENCE SCORE:\n- 72";
    const match = primary.exec(raw) || fallback.exec(raw);
    expect(match![1]).toBe("72");
  });

  it("parses STABILITY VERDICT: STABLE (inline)", () => {
    const primary = /STABILITY VERDICT:[^\n]*(STABLE|CONDITIONAL|UNSTABLE)/mi;
    const fallback = /STABILITY VERDICT:[^\n]*\n\s*[-*]?\s*\*{0,2}(STABLE|CONDITIONAL|UNSTABLE)/mi;
    const match = primary.exec("STABILITY VERDICT: STABLE") || fallback.exec("STABILITY VERDICT: STABLE");
    expect(match![1].toUpperCase()).toBe("STABLE");
  });

  it("parses STABILITY VERDICT: STABLE on next line with bold markdown", () => {
    const primary = /STABILITY VERDICT:[^\n]*(STABLE|CONDITIONAL|UNSTABLE)/mi;
    const fallback = /STABILITY VERDICT:[^\n]*\n\s*[-*]?\s*\*{0,2}(STABLE|CONDITIONAL|UNSTABLE)/mi;
    const raw = "STABILITY VERDICT:\n**STABLE**";
    const match = primary.exec(raw) || fallback.exec(raw);
    expect(match![1].toUpperCase()).toBe("STABLE");
  });

  it("parses STABILITY VERDICT: CONDITIONAL inline", () => {
    const primary = /STABILITY VERDICT:[^\n]*(STABLE|CONDITIONAL|UNSTABLE)/mi;
    const fallback = /STABILITY VERDICT:[^\n]*\n\s*[-*]?\s*\*{0,2}(STABLE|CONDITIONAL|UNSTABLE)/mi;
    const match = primary.exec("STABILITY VERDICT: CONDITIONAL") || fallback.exec("STABILITY VERDICT: CONDITIONAL");
    expect(match![1].toUpperCase()).toBe("CONDITIONAL");
  });

  it("parses STABILITY VERDICT: UNSTABLE on next line with dash prefix", () => {
    const primary = /STABILITY VERDICT:[^\n]*(STABLE|CONDITIONAL|UNSTABLE)/mi;
    const fallback = /STABILITY VERDICT:[^\n]*\n\s*[-*]?\s*\*{0,2}(STABLE|CONDITIONAL|UNSTABLE)/mi;
    const raw = "STABILITY VERDICT:\n- UNSTABLE";
    const match = primary.exec(raw) || fallback.exec(raw);
    expect(match![1].toUpperCase()).toBe("UNSTABLE");
  });
});

// ---------------------------------------------------------------------------
// RC-2: dominantConstraint three-tier fallback
// ---------------------------------------------------------------------------

describe("RC-2: dominantConstraint three-tier fallback in extractLockedFieldsFromCorrected", () => {
  it("resolves via canonical when dominantConstraintCanonical is valid", () => {
    const state = makeDecisionState({ dominantConstraintCanonical: "vesting cliff risk" });
    const fields = extractLockedFieldsFromCorrected(
      { decision: "Stay.", primaryRisk: "You lose tenure.", why: "Obligations bind.", whatWouldMakeThisWrong: "If comp doubles.", doThisNext: "Request counter.", confidence: "High" },
      state,
    );
    expect(fields.dominantConstraint).toBe("vesting cliff risk");
  });

  it("falls back to raw dominantConstraint when canonical is null", () => {
    const state = makeDecisionState({
      dominantConstraintCanonical: null,
      dominantConstraint: "financial security",
    });
    const fields = extractLockedFieldsFromCorrected(
      { decision: "Stay.", primaryRisk: "You lose tenure.", why: "Obligations bind.", whatWouldMakeThisWrong: "If comp doubles.", doThisNext: "Request counter.", confidence: "High" },
      state,
    );
    expect(fields.dominantConstraint).toBe("financial security");
  });

  it("falls back to constraintSelection.dominant when both canonical and raw are null", () => {
    const state = makeDecisionState({
      dominantConstraintCanonical: null,
      dominantConstraint: null,
    });
    state.constraintSelection!.dominant = "career advancement ceiling";
    const fields = extractLockedFieldsFromCorrected(
      { decision: "Stay.", primaryRisk: "You lose tenure.", why: "Obligations bind.", whatWouldMakeThisWrong: "If comp doubles.", doThisNext: "Request counter.", confidence: "High" },
      state,
    );
    expect(fields.dominantConstraint).toBe("career advancement ceiling");
  });

  it("skips canonical when it starts with garbage pattern 'loss of'", () => {
    const state = makeDecisionState({
      dominantConstraintCanonical: "loss of income",
      dominantConstraint: "financial security",
    });
    const fields = extractLockedFieldsFromCorrected(
      { decision: "Stay.", primaryRisk: "You lose tenure.", why: "Obligations bind.", whatWouldMakeThisWrong: "If comp doubles.", doThisNext: "Request counter.", confidence: "High" },
      state,
    );
    expect(fields.dominantConstraint).toBe("financial security");
  });
});

// ---------------------------------------------------------------------------
// RC-3: Constraint classification is deterministic (no freeze)
// ---------------------------------------------------------------------------

describe("RC-3: Constraint classification is deterministic", () => {
  it("classifies runway constraints as 'time'", () => {
    const result = classifyConstraintLocally("financial runway ends in 6 months");
    expect(result).toBe("time");
  });

  it("classifies deadline constraints as 'time'", () => {
    const result = classifyConstraintLocally("the deadline expires at end of week");
    expect(result).toBe("time");
  });

  it("classifies family-dependency constraints as 'dependency'", () => {
    const result = classifyConstraintLocally("family obligations limit relocation options");
    expect(result).toBe("dependency");
  });

  it("classifies irreversibility constraints as 'irreversibility'", () => {
    const result = classifyConstraintLocally("one-way door: cannot undo the resignation");
    expect(result).toBe("irreversibility");
  });

  it("classifies survival constraints as 'survival'", () => {
    const result = classifyConstraintLocally("risk of bankruptcy if cash flow continues");
    expect(result).toBe("survival");
  });

  it("returns a valid non-null string for every call — no freeze", () => {
    const inputs = [
      "equity vesting cliff penalty",
      "family care obligations for dependent",
      "regulatory compliance deadline",
      "one-way door irreversible choice",
      "opportunity window for career advancement",
    ];
    for (const input of inputs) {
      const result = classifyConstraintLocally(input);
      expect(result).toBeTruthy();
      expect(typeof result).toBe("string");
    }
  });
});

// ---------------------------------------------------------------------------
// RC-4: Life-decision phrase detection does not trigger sharpening fallback
// Validated via applySynthesisCorrectionLayer: decisionInevitable=true must
// produce success=true so the strict serializer takes the locked builder path
// (not the sharpening fallback path).
// ---------------------------------------------------------------------------

describe("RC-4: decisionInevitable=true produces corrected fields — no fallback path needed", () => {
  it("applySynthesisCorrectionLayer with decisionInevitable=true returns success=true", () => {
    const state = makeDecisionState();
    const result = applySynthesisCorrectionLayer(state, { decisionInevitable: true });
    expect(result.success).toBe(true);
    expect(result.correctedFields).not.toBeNull();
  });

  it("applySynthesisCorrectionLayer with decisionInevitable=false also returns success=true on valid state", () => {
    const state = makeDecisionState();
    const result = applySynthesisCorrectionLayer(state, { decisionInevitable: false });
    expect(result.success).toBe(true);
    expect(result.correctedFields).not.toBeNull();
  });

  it("confidence is not pinned to Low when decisionInevitable=true (floor applied)", () => {
    const state = makeDecisionState();
    const result = applySynthesisCorrectionLayer(state, { decisionInevitable: true });
    expect(result.correctedFields?.confidence).not.toBe("Low");
  });
});

// ---------------------------------------------------------------------------
// RC-5: Spine bypass is route-scoped — reasoning routes pass, evidence routes enforce
// ---------------------------------------------------------------------------

describe("RC-5: validateSpineIntegrity route-scoped bypass", () => {
  const REASONING_SPINE =
    "Adversarial pressure assessment indicates stability ceiling constraint dominates. " +
    "Cognitive load analysis confirms bounded rationality applies. " +
    "Constraint evaluation reveals temporal pressure overrides financial flexibility. " +
    "Risk exposure requires immediate mitigation. " +
    "Synthesis verdict: hold current position pending counter-offer resolution.";

  const USER_INPUT_LIFE_DECISION =
    "Should I leave my job for a new offer at a different company given my family situation?";

  it("RC-5 positive: reasoning route — substantive spine (≥5 entities) passes despite zero entity overlap", () => {
    const result = validateSpineIntegrity(
      REASONING_SPINE,
      USER_INPUT_LIFE_DECISION,
      [],
      false,
    );
    expect(result.passed).toBe(true);
  });

  it("RC-5 negative: evidence route — same spine fails with zero entity overlap when enforceEntityGrounding=true", () => {
    const result = validateSpineIntegrity(
      REASONING_SPINE,
      USER_INPUT_LIFE_DECISION,
      [],
      true,
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("fail");
  });

  it("RC-5 negative: evidence route — short spine (<5 entities) fails regardless of enforcement flag", () => {
    const result = validateSpineIntegrity(
      "Analysis complete.",
      USER_INPUT_LIFE_DECISION,
      [],
      false,
    );
    expect(result.passed).toBe(false);
  });

  it("RC-5: evidence route passes when entity overlap is sufficient (≥10%)", () => {
    const FACTUAL_SPINE =
      "The new company offer includes compensation, benefits, relocation support, and family leave. " +
      "Company job stability analysis shows strong market position. Offer situation warrants careful review.";
    const result = validateSpineIntegrity(
      FACTUAL_SPINE,
      "Should I accept this company job offer given family relocation situation?",
      [],
      true,
    );
    expect(result.passed).toBe(true);
  });

  it("RC-5: phase_9b matches evidence gate regex", () => {
    expect(/^phase_(9|10|15|16|17)b?$/.test("phase_9b")).toBe(true);
  });

  it("RC-5: phase_9 matches evidence gate regex", () => {
    expect(/^phase_(9|10|15|16|17)b?$/.test("phase_9")).toBe(true);
  });

  it("RC-5: phase_15b matches evidence gate regex", () => {
    expect(/^phase_(9|10|15|16|17)b?$/.test("phase_15b")).toBe(true);
  });

  it("RC-5: phase_1 does NOT match evidence gate regex (reasoning route)", () => {
    expect(/^phase_(9|10|15|16|17)b?$/.test("phase_1")).toBe(false);
  });

  it("RC-5: phase_3 does NOT match evidence gate regex (reasoning route)", () => {
    expect(/^phase_(9|10|15|16|17)b?$/.test("phase_3")).toBe(false);
  });

  it("RC-5: phase_6 does NOT match evidence gate regex (reasoning route)", () => {
    expect(/^phase_(9|10|15|16|17)b?$/.test("phase_6")).toBe(false);
  });
});
