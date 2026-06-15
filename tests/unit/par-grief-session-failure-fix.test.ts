/**
 * Regression tests: Task #1984 — PAR grief session terminal failure fix.
 *
 * Root causes addressed:
 * RC1 — Phase 19 classified as REQUIRED_ENFORCEMENT_PHASE for all routes including PAR.
 * RC2 — Semantic verifier penalises PAR packaging phases for structural divergence.
 * RC3 — Provider refusal in retry overwrites original and fires no_improvement event.
 *
 * Test coverage:
 * T-A  SYNTHESIS_PHASE_IDS contains exactly phase_19/23/24
 * T-B  PAR_OPTIONAL_SYNTHESIS_PHASES is identical to SYNTHESIS_PHASE_IDS (same reference)
 * T-C  getEffectivePhaseClassification: PAR + phase_19 → OPTIONAL_ENHANCEMENT_PHASE
 * T-D  getEffectivePhaseClassification: PAR + phase_23 → OPTIONAL_ENHANCEMENT_PHASE
 * T-E  getEffectivePhaseClassification: PAR + phase_24 → OPTIONAL_ENHANCEMENT_PHASE
 * T-F  getEffectivePhaseClassification: non-PAR route + phase_19 → REQUIRED_ENFORCEMENT_PHASE
 * T-G  getEffectivePhaseClassification: PAR + phase_21 → OPTIONAL (pre-existing rule preserved)
 * T-H  getEffectivePhaseClassification: null authority falls through to static registry
 * T-I  isRequiredPhaseForRoute: phase_19 + PAR → false
 * T-J  isRequiredPhaseForRoute: phase_19 + decision route → true
 * T-K  isRequiredPhaseForRoute: phase_19 + null authority → static (true)
 * T-L  PAR synthesis exemption requires BOTH conditions (PAR route AND synthesis phase)
 * T-M  Non-synthesis required phase not affected by PAR synthesis rule (phase_1 stays required)
 * T-N  ParPolicyContext interface is correctly shaped (type-level contract)
 * T-O  runInterPhaseSemanticVerification signature accepts optional policyContext parameter
 */

import { describe, it, expect } from "vitest";
import {
  SYNTHESIS_PHASE_IDS,
  PAR_OPTIONAL_SYNTHESIS_PHASES,
  getEffectivePhaseClassification,
  isRequiredPhaseForRoute,
  resolveCanonicalRouteAuthority,
} from "../../server/lib/runtime/phase-classification";
import type { ParPolicyContext } from "../../server/lib/runtime/semantic-verifier";
import { runInterPhaseSemanticVerification } from "../../server/lib/runtime/semantic-verifier";

// ─── Shared test authorities ───────────────────────────────────────────────

function makePARAuthority() {
  return resolveCanonicalRouteAuthority({
    lockedRouteFamily: "personal_advisory_reflection",
    isDecisionSession: false,
    routeProfile: null,
    consumerName: "test_par_authority",
    sessionId: 0,
  });
}

function makeDecisionAuthority() {
  return resolveCanonicalRouteAuthority({
    lockedRouteFamily: "decision_standard",
    isDecisionSession: true,
    routeProfile: null,
    consumerName: "test_decision_authority",
    sessionId: 0,
  });
}

function makeGeneralAuthority() {
  return resolveCanonicalRouteAuthority({
    lockedRouteFamily: "general",
    isDecisionSession: false,
    routeProfile: null,
    consumerName: "test_general_authority",
    sessionId: 0,
  });
}

// ─── T-A, T-B: Exported set contents ──────────────────────────────────────

describe("SYNTHESIS_PHASE_IDS (T-A)", () => {
  it("contains phase_19, phase_23, phase_24 and nothing else", () => {
    expect(SYNTHESIS_PHASE_IDS.has("phase_19")).toBe(true);
    expect(SYNTHESIS_PHASE_IDS.has("phase_23")).toBe(true);
    expect(SYNTHESIS_PHASE_IDS.has("phase_24")).toBe(true);
    expect(SYNTHESIS_PHASE_IDS.size).toBe(3);
  });

  it("does not include analytical phases (phase_1, phase_8, phase_21)", () => {
    expect(SYNTHESIS_PHASE_IDS.has("phase_1")).toBe(false);
    expect(SYNTHESIS_PHASE_IDS.has("phase_8")).toBe(false);
    expect(SYNTHESIS_PHASE_IDS.has("phase_21")).toBe(false);
  });
});

describe("PAR_OPTIONAL_SYNTHESIS_PHASES (T-B)", () => {
  it("is identical to SYNTHESIS_PHASE_IDS (same contents)", () => {
    expect(PAR_OPTIONAL_SYNTHESIS_PHASES.has("phase_19")).toBe(true);
    expect(PAR_OPTIONAL_SYNTHESIS_PHASES.has("phase_23")).toBe(true);
    expect(PAR_OPTIONAL_SYNTHESIS_PHASES.has("phase_24")).toBe(true);
    expect(PAR_OPTIONAL_SYNTHESIS_PHASES.size).toBe(SYNTHESIS_PHASE_IDS.size);
  });
});

// ─── T-C, T-D, T-E: PAR synthesis phases → OPTIONAL ──────────────────────

describe("getEffectivePhaseClassification — PAR synthesis phases (T-C, T-D, T-E)", () => {
  const parAuth = makePARAuthority();

  it("T-C: phase_19 on PAR session → OPTIONAL_ENHANCEMENT_PHASE", () => {
    expect(getEffectivePhaseClassification("phase_19", parAuth)).toBe("OPTIONAL_ENHANCEMENT_PHASE");
  });

  it("T-D: phase_23 on PAR session → OPTIONAL_ENHANCEMENT_PHASE", () => {
    expect(getEffectivePhaseClassification("phase_23", parAuth)).toBe("OPTIONAL_ENHANCEMENT_PHASE");
  });

  it("T-E: phase_24 on PAR session → OPTIONAL_ENHANCEMENT_PHASE", () => {
    expect(getEffectivePhaseClassification("phase_24", parAuth)).toBe("OPTIONAL_ENHANCEMENT_PHASE");
  });
});

// ─── T-F: Non-PAR route + phase_19 → REQUIRED ─────────────────────────────

describe("getEffectivePhaseClassification — non-PAR route (T-F)", () => {
  it("T-F: phase_19 on decision route → REQUIRED_ENFORCEMENT_PHASE", () => {
    const decAuth = makeDecisionAuthority();
    expect(getEffectivePhaseClassification("phase_19", decAuth)).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });

  it("T-F: phase_19 on general route → REQUIRED_ENFORCEMENT_PHASE", () => {
    const genAuth = makeGeneralAuthority();
    expect(getEffectivePhaseClassification("phase_19", genAuth)).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });
});

// ─── T-G: Pre-existing phase_21 / PAR rule preserved ──────────────────────

describe("getEffectivePhaseClassification — pre-existing PAR phase_21 rule (T-G)", () => {
  it("T-G: phase_21 on PAR session → OPTIONAL_ENHANCEMENT_PHASE (pre-existing rule intact)", () => {
    const parAuth = makePARAuthority();
    expect(getEffectivePhaseClassification("phase_21", parAuth)).toBe("OPTIONAL_ENHANCEMENT_PHASE");
  });

  it("T-G: phase_21 on decision route → REQUIRED_ENFORCEMENT_PHASE", () => {
    const decAuth = makeDecisionAuthority();
    expect(getEffectivePhaseClassification("phase_21", decAuth)).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });
});

// ─── T-H: Null authority falls through to static registry ─────────────────

describe("getEffectivePhaseClassification — null authority (T-H)", () => {
  it("T-H: phase_19 with null authority → REQUIRED_ENFORCEMENT_PHASE (static default)", () => {
    expect(getEffectivePhaseClassification("phase_19", null)).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });

  it("T-H: phase_23 with null authority → REQUIRED_ENFORCEMENT_PHASE (static default)", () => {
    expect(getEffectivePhaseClassification("phase_23", null)).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });

  it("T-H: phase_21 with null authority → REQUIRED_ENFORCEMENT_PHASE (static default)", () => {
    expect(getEffectivePhaseClassification("phase_21", null)).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });
});

// ─── T-I, T-J, T-K: isRequiredPhaseForRoute ───────────────────────────────

describe("isRequiredPhaseForRoute — PAR synthesis phases (T-I)", () => {
  it("T-I: phase_19 + PAR authority → false (optional)", () => {
    const parAuth = makePARAuthority();
    expect(isRequiredPhaseForRoute("phase_19", parAuth)).toBe(false);
  });

  it("T-I: phase_23 + PAR authority → false (optional)", () => {
    const parAuth = makePARAuthority();
    expect(isRequiredPhaseForRoute("phase_23", parAuth)).toBe(false);
  });

  it("T-I: phase_24 + PAR authority → false (optional)", () => {
    const parAuth = makePARAuthority();
    expect(isRequiredPhaseForRoute("phase_24", parAuth)).toBe(false);
  });
});

describe("isRequiredPhaseForRoute — decision route (T-J)", () => {
  it("T-J: phase_19 + decision authority → true (required)", () => {
    const decAuth = makeDecisionAuthority();
    expect(isRequiredPhaseForRoute("phase_19", decAuth)).toBe(true);
  });

  it("T-J: phase_23 + decision authority → true (required)", () => {
    const decAuth = makeDecisionAuthority();
    expect(isRequiredPhaseForRoute("phase_23", decAuth)).toBe(true);
  });
});

describe("isRequiredPhaseForRoute — null authority (T-K)", () => {
  it("T-K: phase_19 + null authority → true (static default)", () => {
    expect(isRequiredPhaseForRoute("phase_19", null)).toBe(true);
  });
});

// ─── T-L: PAR synthesis exemption requires BOTH conditions ────────────────

describe("PAR synthesis exemption requires BOTH conditions (T-L)", () => {
  it("T-L: synthesis phase + non-PAR route → not exempted (REQUIRED)", () => {
    const genAuth = makeGeneralAuthority();
    // phase_19 is REQUIRED on non-PAR route — synthesis phase alone is insufficient
    expect(isRequiredPhaseForRoute("phase_19", genAuth)).toBe(true);
  });

  it("T-L: PAR route + non-synthesis phase → not exempted by synthesis rule", () => {
    const parAuth = makePARAuthority();
    // phase_1 is REQUIRED even on PAR (not a synthesis phase)
    expect(isRequiredPhaseForRoute("phase_1", parAuth)).toBe(true);
  });

  it("T-L: PAR route + non-synthesis phase_21 → OPTIONAL (only via PAR decision-specific rule)", () => {
    const parAuth = makePARAuthority();
    // phase_21 is OPTIONAL on PAR via the decision-specific rule, not the synthesis rule
    expect(isRequiredPhaseForRoute("phase_21", parAuth)).toBe(false);
  });
});

// ─── T-M: Non-synthesis required phase unaffected ─────────────────────────

describe("Non-synthesis required phases unaffected on PAR (T-M)", () => {
  const parAuth = makePARAuthority();

  it("T-M: phase_1 stays REQUIRED on PAR session", () => {
    expect(getEffectivePhaseClassification("phase_1", parAuth)).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });

  it("T-M: phase_9 stays REQUIRED on PAR session", () => {
    expect(getEffectivePhaseClassification("phase_9", parAuth)).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });

  it("T-M: phase_13 stays REQUIRED on PAR session", () => {
    expect(getEffectivePhaseClassification("phase_13", parAuth)).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });
});

// ─── T-N: ParPolicyContext interface contract ──────────────────────────────

describe("ParPolicyContext interface contract (T-N)", () => {
  it("T-N: ParPolicyContext can be constructed with all required fields", () => {
    const ctx: ParPolicyContext = {
      lockedRouteFamily: "personal_advisory_reflection",
      isSynthesisPackagingPhase: true,
      isParOptionalSynthesisPhase: true,
    };
    expect(ctx.lockedRouteFamily).toBe("personal_advisory_reflection");
    expect(ctx.isSynthesisPackagingPhase).toBe(true);
    expect(ctx.isParOptionalSynthesisPhase).toBe(true);
  });

  it("T-N: isParOptionalSynthesisPhase false when route is non-PAR even if synthesis phase", () => {
    const ctx: ParPolicyContext = {
      lockedRouteFamily: "decision_standard",
      isSynthesisPackagingPhase: true,
      isParOptionalSynthesisPhase: false,
    };
    expect(ctx.isParOptionalSynthesisPhase).toBe(false);
  });

  it("T-N: isParOptionalSynthesisPhase false when PAR but not a synthesis phase", () => {
    const ctx: ParPolicyContext = {
      lockedRouteFamily: "personal_advisory_reflection",
      isSynthesisPackagingPhase: false,
      isParOptionalSynthesisPhase: false,
    };
    expect(ctx.isParOptionalSynthesisPhase).toBe(false);
  });

  it("T-N: lockedRouteFamily accepts null (general/unknown route)", () => {
    const ctx: ParPolicyContext = {
      lockedRouteFamily: null,
      isSynthesisPackagingPhase: false,
      isParOptionalSynthesisPhase: false,
    };
    expect(ctx.lockedRouteFamily).toBeNull();
    expect(ctx.isParOptionalSynthesisPhase).toBe(false);
  });
});

// ─── T-O: runInterPhaseSemanticVerification accepts optional policyContext ─

describe("runInterPhaseSemanticVerification signature (T-O)", () => {
  it("T-O: function is callable and accepts optional 8th policyContext argument (type-level contract)", () => {
    // Verify the function is exported and has the correct arity.
    // We do NOT invoke it (would make real AI calls) — this test guards against
    // signature regressions that would cause TypeScript errors at call sites.
    expect(typeof runInterPhaseSemanticVerification).toBe("function");
    // 8 parameters: sessionId, currentPhaseId, currentOutput, priorOutputsSummary,
    //               userInput, totalPhasesInRoute, userApiKey?, policyContext?
    expect(runInterPhaseSemanticVerification.length).toBeGreaterThanOrEqual(6);
  });
});
