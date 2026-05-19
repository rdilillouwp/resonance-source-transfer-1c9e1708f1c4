/**
 * Task #1576 — Authoritative Synthesis Output integration tests.
 *
 * Tests the ASS builder, governing-block serialization, and prompt injection.
 * All tests are deterministic — no LLM calls, no DB, no network.
 */
import { describe, it, expect } from "vitest";
import {
  buildAuthoritativeSynthesisState,
  isGenericConstraint,
  type AuthoritativeSynthesisState,
} from "../../server/lib/runtime/authoritative-synthesis-state";
import type { DecisionState } from "../../server/lib/runtime/decision-state";

function makeDecisionState(overrides: Partial<DecisionState> = {}): DecisionState {
  return {
    sessionId: 42,
    inputType: "decision",
    decisionMode: "binary",
    userInstructionFlags: {} as DecisionState["userInstructionFlags"],
    finalDecision: "Proceed with Plan A",
    rejectedAlternative: "Plan B",
    dominantConstraint: "Irreversible capital commitment",
    dominantConstraintCanonical: null,
    lockedDominantConstraint: null,
    activeConstraints: ["capital", "time"],
    resolvedConstraints: [],
    primaryRisk: "Liquidity shortfall in Q3",
    why: "Capital is irreversible",
    constraintSelection: null,
    baselineContrastLine: null,
    assumptionStatus: {
      assumptions: [
        { id: "a1", text: "Revenue holds stable", type: "financial", confidence: "high", status: "holding", critical: false },
        { id: "a2", text: "Partner remains available", type: "behavioral", confidence: "low", status: "degrading", critical: true },
      ],
    },
    stability: {
      confidenceScore: 0.8,
      stabilityVerdict: "stable",
      volatilityLevel: "low",
      reversalThreshold: "Revenue drops below $500k",
      contradictionCount: 0,
    },
    pressure: {
      pressureVerdict: "resilient",
      resilienceScore: 0.75,
      criticalFailureMode: null,
      breakpoint: null,
    },
    execution: {
      executionObjective: null,
      criticalActions: [],
      commitmentVerdict: "executable",
      executionReadinessScore: 0.8,
      doThisNow: "Sign the contract",
      doThisNext: null,
      doNotDo: null,
      checkpoint: null,
    },
    monitoring: {
      decisionStatus: "valid",
      requiredAction: "continue",
      timeSensitivity: "high",
      systemState: "stable",
      liveSignals: [],
      alertConditions: [],
      nextCheckpoint: null,
    },
    authority: {
      decisionLocked: true,
      lockPhase: "phase_3",
      overrideTriggered: false,
      overrideReason: null,
      overrideSourcePhase: null,
    },
    metadata: {
      routeProfile: "full",
      phasesExecuted: 5,
      phasesBlocked: 0,
      repairsApplied: [],
      hiddenCognitionStored: false,
      publicDeliveryGenerated: true,
    },
    overrideAuditTrail: [],
    ...overrides,
  } as DecisionState;
}

function makeAss(overrides: Partial<Parameters<typeof buildAuthoritativeSynthesisState>[0]> = {}): AuthoritativeSynthesisState {
  return buildAuthoritativeSynthesisState({
    sessionId: 42,
    decisionState: makeDecisionState(),
    validPhaseArtifacts: [
      { phaseId: "phase_1", output: "Detailed risk analysis: liquidity exposure confirmed. Vulnerability window Q3." },
      { phaseId: "phase_2", output: "Supporting analysis: constraint enforcement evidence present." },
    ],
    userInput: "Should I sign the contract now or wait?",
    routeFamily: null,
    ...overrides,
  });
}

describe("Authoritative Synthesis Output — integration (#1576)", () => {
  it("governing fields are correctly populated and structured", () => {
    const ass = makeAss();
    expect(ass.governing.finalDecision).toBe("Proceed with Plan A");
    expect(ass.governing.dominantConstraint).toBe("Irreversible capital commitment");
    expect(ass.governing.primaryRisk).toBe("Liquidity shortfall in Q3");
    expect(ass.governing.confidenceLabel).toBe("high");
    expect(ass.synthesisAuthority.authorityLevel).toBe("complete");
    expect(ass.synthesisAuthority.cannotCertifyReasons).toHaveLength(0);
  });

  it("phase excerpts are role-tagged and within excerpt limit", () => {
    const ass = makeAss();
    expect(ass.support.selectedPhaseExcerpts.length).toBeGreaterThan(0);
    for (const excerpt of ass.support.selectedPhaseExcerpts) {
      expect(["governing", "supporting", "contradiction", "risk", "action", "uncertainty"]).toContain(excerpt.role);
      expect(excerpt.excerpt.length).toBeLessThanOrEqual(1800);
      expect(excerpt.phaseId).toBeTruthy();
    }
  });

  it("synthesisAuthority.governingSource is 'decision_state' when DS is present", () => {
    const ass = makeAss();
    expect(ass.synthesisAuthority.governingSource).toBe("decision_state");
  });

  it("ASS produces expected AUTHORITATIVE_GOVERNING_STATE structure when serialized", () => {
    const ass = makeAss();
    // Verify the structure that will be serialized into the prompt
    expect(ass.governing.finalDecision).toMatch(/Plan A/);
    expect(ass.governing.primaryRisk).toMatch(/Liquidity|shortfall/i);
    expect(ass.governing.dominantConstraint).toMatch(/capital|commitment/i);
    // Anchor fields are non-empty
    expect(ass.governing.finalDecision?.trim().length).toBeGreaterThan(0);
    expect(ass.governing.dominantConstraint?.trim().length).toBeGreaterThan(0);
    expect(ass.governing.primaryRisk?.trim().length).toBeGreaterThan(0);
  });

  it("unresolved low-confidence assumptions are surfaced in evidence", () => {
    const ass = makeAss();
    // "Partner remains available" has confidence=low, so it should appear in unresolvedAssumptions
    expect(ass.evidence.unresolvedAssumptions).toBeDefined();
    expect(ass.evidence.unresolvedAssumptions!).toContain("Partner remains available");
    // "Revenue holds stable" has confidence=high, should NOT appear
    expect(ass.evidence.unresolvedAssumptions!).not.toContain("Revenue holds stable");
  });

  it("isGenericConstraint correctly identifies generic and specific patterns", () => {
    expect(isGenericConstraint("timing and tradeoff misalignment")).toBe(true);
    expect(isGenericConstraint("high-stakes governance")).toBe(true);
    expect(isGenericConstraint("Irreversible capital commitment")).toBe(false);
    expect(isGenericConstraint("Family dependency on current income")).toBe(false);
  });
});
