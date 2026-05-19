import { describe, it, expect } from "vitest";
import {
  buildAuthoritativeSynthesisState,
  isGenericConstraint,
  type BuildAuthoritativeSynthesisStateParams,
  type AuthoritativeSynthesisState,
} from "../../server/lib/runtime/authoritative-synthesis-state";
import type { DecisionState } from "../../server/lib/runtime/decision-state";

function makeDecisionState(overrides: Partial<DecisionState> = {}): DecisionState {
  return {
    sessionId: 1,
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
    why: "Because capital is irreversible",
    constraintSelection: null,
    baselineContrastLine: null,
    assumptionStatus: { assumptions: [] },
    stability: {
      confidenceScore: 80,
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

function makeParams(overrides: Partial<BuildAuthoritativeSynthesisStateParams> = {}): BuildAuthoritativeSynthesisStateParams {
  return {
    sessionId: 1,
    decisionState: makeDecisionState(),
    validPhaseArtifacts: [
      { phaseId: "phase_1", output: "Strong analytical output with risk assessment and detailed exposure analysis" },
      { phaseId: "phase_2", output: "Supporting factual analysis with vulnerability details" },
    ],
    userInput: "Should I sign the contract now or wait?",
    routeFamily: null,
    ...overrides,
  };
}

describe("buildAuthoritativeSynthesisState (#1576)", () => {
  it("returns a valid AuthoritativeSynthesisState with all required fields", () => {
    const result = buildAuthoritativeSynthesisState(makeParams());
    expect(result.sessionId).toBe(1);
    expect(result.governing).toBeDefined();
    expect(result.synthesisAuthority).toBeDefined();
    expect(result.domain).toBeDefined();
    expect(result.support).toBeDefined();
    expect(result.evidence).toBeDefined();
  });

  it("populates governing fields from DecisionState", () => {
    const result = buildAuthoritativeSynthesisState(makeParams());
    expect(result.governing.finalDecision).toBe("Proceed with Plan A");
    expect(result.governing.dominantConstraint).toBe("Irreversible capital commitment");
    expect(result.governing.primaryRisk).toBe("Liquidity shortfall in Q3");
    expect(result.governing.recommendedAction).toBe("Sign the contract");
    expect(result.governing.reversalThreshold).toBe("Revenue drops below $500k");
    expect(result.governing.confidenceScore).toBe(80);
    expect(result.governing.confidenceLabel).toBe("high");
    expect(result.governing.stabilityVerdict).toBe("stable");
  });

  it("sets authority level to 'complete' when all 3 governing fields are present", () => {
    const result = buildAuthoritativeSynthesisState(makeParams());
    expect(result.synthesisAuthority.authorityLevel).toBe("complete");
    expect(result.synthesisAuthority.governingSource).toBe("decision_state");
  });

  it("degrades authority to 'partial' when one governing field is missing", () => {
    const result = buildAuthoritativeSynthesisState(
      makeParams({
        decisionState: makeDecisionState({ primaryRisk: null }),
      }),
    );
    expect(result.synthesisAuthority.authorityLevel).toBe("partial");
    expect(result.synthesisAuthority.cannotCertifyReasons).toContain("missing_primary_risk");
  });

  it("repairs generic dominantConstraint from constraintSelection.dominant", () => {
    const ds = makeDecisionState({
      dominantConstraint: "timing and tradeoff misalignment",
      constraintSelection: {
        dominant: "Irreversible capital lock-in",
        candidates: [],
        eliminations: [],
        selectionReason: "highest irreversibility",
        discarded: [],
        tieBreakUsed: false,
        crossValidationPassed: true,
        reselectionTriggered: false,
        reselectionReason: null,
        originalDominant: null,
        newDominant: null,
      },
    });
    const result = buildAuthoritativeSynthesisState(makeParams({ decisionState: ds }));
    expect(result.governing.dominantConstraint).toBe("Irreversible capital lock-in");
    expect(result.synthesisAuthority.cannotCertifyReasons).not.toContain("generic_dominant_constraint");
  });

  it("marks generic dominantConstraint as [LOW CONFIDENCE] when repair fails", () => {
    const ds = makeDecisionState({
      dominantConstraint: "high-stakes governance",
      constraintSelection: null,
    });
    const result = buildAuthoritativeSynthesisState(makeParams({ decisionState: ds }));
    expect(result.governing.dominantConstraint).toBe("high-stakes governance");
    expect(result.synthesisAuthority.cannotCertifyReasons).toContain("generic_dominant_constraint");
  });

  it("sets authority to 'degraded' (not 'insufficient') when decisionState is null, per spec", () => {
    const result = buildAuthoritativeSynthesisState(
      makeParams({ decisionState: null }),
    );
    // Spec: if decisionState is null → governingSource="validated_phase_outputs", authorityLevel="degraded"
    // "insufficient" is reserved for callers to mark the ASS as entirely unusable — not for DS-null.
    expect(result.synthesisAuthority.authorityLevel).toBe("degraded");
    expect(result.synthesisAuthority.governingSource).toBe("validated_phase_outputs");
    expect(result.synthesisAuthority.cannotCertifyReasons).toContain("no_decision_state");
  });

  it("uses preSynthesisDecisionType to lower authority if more conservative", () => {
    const result = buildAuthoritativeSynthesisState(
      makeParams({ preSynthesisDecisionType: "underdetermined" }),
    );
    // DS would be 'complete' but preSynthesisDecisionType maps to 'degraded'
    expect(result.synthesisAuthority.authorityLevel).toBe("degraded");
  });

  it("selects voice profile from buyerVertical when present", () => {
    const result = buildAuthoritativeSynthesisState(
      makeParams({ buyerVertical: "legal" }),
    );
    expect(result.domain.voiceProfile).toBe("legal");
    expect(result.domain.forbiddenTone.length).toBeGreaterThan(0);
  });

  it("infers voice profile from prompt text when buyerVertical is absent", () => {
    const result = buildAuthoritativeSynthesisState(
      makeParams({
        userInput: "Does our AML policy satisfy FINRA supervision requirements?",
      }),
    );
    expect(result.domain.voiceProfile).toBe("financial_compliance");
  });

  it("selects top-scoring phase as strongestSupport", () => {
    const longOutput = "A".repeat(5000) + " risk exposure failure vulnerability";
    const shortOutput = "Short output";
    const result = buildAuthoritativeSynthesisState(
      makeParams({
        validPhaseArtifacts: [
          { phaseId: "phase_short", output: shortOutput },
          { phaseId: "phase_long", output: longOutput },
        ],
      }),
    );
    expect(result.evidence.strongestSupport).toBeDefined();
    expect(result.evidence.strongestSupport!.length).toBeGreaterThan(0);
    // The long output should score higher
    expect(result.evidence.strongestSupport![0].length).toBeGreaterThan(
      result.evidence.weakestSupport![0].length,
    );
  });

  it("contradiction-role mapping: overrideAuditTrail non-final phases get contradiction role, final gets governing", () => {
    // overrideAuditTrail with 2 entries: phase_1 triggered contradiction/override,
    // phase_2 is the final/governing override source.
    const dsWithOverrides = makeDecisionState({
      overrideAuditTrail: [
        { sourcePhase: "phase_1", reason: "contradiction detected", triggeredAt: "phase_2" } as DecisionState["overrideAuditTrail"][number],
        { sourcePhase: "phase_2", reason: "governing override", triggeredAt: "phase_3" } as DecisionState["overrideAuditTrail"][number],
      ],
    });
    const result = buildAuthoritativeSynthesisState(
      makeParams({
        decisionState: dsWithOverrides,
        validPhaseArtifacts: [
          { phaseId: "phase_1", output: "Phase 1 output: the constraint is the timeline pressure and delivery risk." },
          { phaseId: "phase_2", output: "Phase 2 governing override: the dominant constraint is irreversible capital commitment." },
          { phaseId: "phase_3", output: "Phase 3 supporting evidence: risk assessment confirms Q3 shortfall." },
        ],
      }),
    );
    const excerpts = result.support.selectedPhaseExcerpts;
    const phase1Excerpt = excerpts.find(e => e.phaseId === "phase_1");
    const phase2Excerpt = excerpts.find(e => e.phaseId === "phase_2");
    const phase3Excerpt = excerpts.find(e => e.phaseId === "phase_3");
    // phase_1 is a non-final override source → contradiction role
    expect(phase1Excerpt).toBeDefined();
    expect(phase1Excerpt!.role).toBe("contradiction");
    // phase_2 is the final override source → governing role
    expect(phase2Excerpt).toBeDefined();
    expect(phase2Excerpt!.role).toBe("governing");
    // phase_3 is not in overrideAuditTrail → supporting or risk role
    expect(phase3Excerpt).toBeDefined();
    expect(["supporting", "risk"]).toContain(phase3Excerpt!.role);
  });
});

describe("isGenericConstraint (#1576)", () => {
  it("identifies known generic patterns", () => {
    expect(isGenericConstraint("timing and tradeoff misalignment")).toBe(true);
    expect(isGenericConstraint("high-stakes governance")).toBe(true);
    expect(isGenericConstraint("generic constraint")).toBe(true);
  });

  it("passes non-generic constraints", () => {
    expect(isGenericConstraint("Irreversible capital commitment")).toBe(false);
    expect(isGenericConstraint("Family dependency on current income")).toBe(false);
  });

  it("handles null and empty strings safely", () => {
    expect(isGenericConstraint(null)).toBe(false);
    expect(isGenericConstraint("")).toBe(false);
    expect(isGenericConstraint("   ")).toBe(false);
  });
});
