/**
 * tests/unit/resolve-canonical-route-authority.test.ts
 *
 * Unit tests for resolveCanonicalRouteAuthority — Task #1957.
 *
 * Covers:
 *   1. PAR conflict resolution (primary bug: lockedRouteFamily=PAR + isDecisionSession=true)
 *   2. Known decision families resolve correctly
 *   3. Non-decision families resolve correctly
 *   4. Fallback to isDecisionSession when lockedRouteFamily is absent
 *   5. routeProfile as secondary signal when lockedRouteFamily is absent
 *   6. effectiveFamily field accuracy
 *   7. Conflict detection precision
 *   8. New v2 interface fields: questionShape, consumerName, resolvedViaRouteProfile, resolvedRouteProfile
 *   9. getEffectivePhaseClassification / isRequiredPhaseForRoute PAR phase_21 guard
 *  10. Integration: delivery gate does not block PAR sessions
 */
import { describe, it, expect } from "vitest";
import {
  resolveCanonicalRouteAuthority,
  getEffectivePhaseClassification,
  isRequiredPhaseForRoute,
} from "../../server/lib/runtime/phase-classification";
import { runDeliveryGate } from "../../server/lib/runtime/delivery-gate";

// ---------------------------------------------------------------------------
// resolveCanonicalRouteAuthority
// ---------------------------------------------------------------------------

describe("resolveCanonicalRouteAuthority", () => {
  describe("PAR conflict resolution — Task #1957 primary fix", () => {
    it("returns isDecisionRoute=false for PAR even when isDecisionSession=true (stale flag)", () => {
      const result = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "personal_advisory_reflection",
        isDecisionSession: true,
      });
      expect(result.isDecisionRoute).toBe(false);
      expect(result.isPersonalAdvisory).toBe(true);
      expect(result.source).toBe("lockedRouteFamily");
      expect(result.conflictDetected).toBe(true);
      expect(result.conflictDetail).toBeTruthy();
    });

    it("returns isPersonalAdvisory=true and isDecisionRoute=false when PAR with isDecisionSession=false", () => {
      const result = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "personal_advisory_reflection",
        isDecisionSession: false,
      });
      expect(result.isDecisionRoute).toBe(false);
      expect(result.isPersonalAdvisory).toBe(true);
      expect(result.conflictDetected).toBe(false);
    });

    it("conflict detail message identifies the contradiction clearly", () => {
      const result = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "personal_advisory_reflection",
        isDecisionSession: true,
        sessionId: 99,
      });
      expect(result.conflictDetail).toContain("lockedRouteFamily");
      expect(result.conflictDetail).toContain("non-decision");
      expect(result.conflictDetail).toContain("authority");
    });

    it("effectiveFamily is the lockedRouteFamily for PAR, not null", () => {
      const result = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "personal_advisory_reflection",
        isDecisionSession: true,
      });
      expect(result.effectiveFamily).toBe("personal_advisory_reflection");
    });
  });

  describe("known decision families", () => {
    it("strategic_decision → isDecisionRoute=true", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "strategic_decision", isDecisionSession: false });
      expect(r.isDecisionRoute).toBe(true);
      expect(r.conflictDetected).toBe(false);
      expect(r.source).toBe("lockedRouteFamily");
    });

    it("personal_decision → isDecisionRoute=true", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "personal_decision", isDecisionSession: false });
      expect(r.isDecisionRoute).toBe(true);
    });

    it("decision_ethics_tradeoff → isDecisionRoute=true", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "decision_ethics_tradeoff", isDecisionSession: true });
      expect(r.isDecisionRoute).toBe(true);
      expect(r.conflictDetected).toBe(false);
    });

    it("future family with 'decision' in name → isDecisionRoute=true by heuristic", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "executive_decision", isDecisionSession: false });
      expect(r.isDecisionRoute).toBe(true);
    });
  });

  describe("non-decision families", () => {
    it("general → isDecisionRoute=false", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "general", isDecisionSession: false });
      expect(r.isDecisionRoute).toBe(false);
      expect(r.isPersonalAdvisory).toBe(false);
    });

    it("relational_emotional + stale isDecisionSession=true → isDecisionRoute=false (conflict detected)", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "relational_emotional", isDecisionSession: true });
      expect(r.isDecisionRoute).toBe(false);
      expect(r.conflictDetected).toBe(true);
    });

    it("career_reflective + stale isDecisionSession=true → isDecisionRoute=false (conflict detected)", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "career_reflective", isDecisionSession: true });
      expect(r.isDecisionRoute).toBe(false);
      expect(r.conflictDetected).toBe(true);
    });

    it("reflective_philosophical → isDecisionRoute=false", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "reflective_philosophical", isDecisionSession: false });
      expect(r.isDecisionRoute).toBe(false);
    });

    it("research_analysis_evidence → isDecisionRoute=false", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "research_analysis_evidence", isDecisionSession: false });
      expect(r.isDecisionRoute).toBe(false);
      expect(r.isPersonalAdvisory).toBe(false);
    });
  });

  describe("fallback to isDecisionSession when lockedRouteFamily is absent", () => {
    it("null lockedRouteFamily + isDecisionSession=true → isDecisionRoute=true", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: null, isDecisionSession: true });
      expect(r.isDecisionRoute).toBe(true);
      expect(r.source).toBe("isDecisionSession_flag");
      expect(r.effectiveFamily).toBe("decision");
      expect(r.conflictDetected).toBe(false);
    });

    it("null lockedRouteFamily + isDecisionSession=false → isDecisionRoute=false, source=none", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: null, isDecisionSession: false });
      expect(r.isDecisionRoute).toBe(false);
      expect(r.source).toBe("none");
    });

    it("undefined lockedRouteFamily treated identically to null", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: undefined, isDecisionSession: true });
      expect(r.isDecisionRoute).toBe(true);
      expect(r.effectiveFamily).toBe("decision");
    });

    it("empty-string lockedRouteFamily treated as absent (falls back to flag)", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "", isDecisionSession: true });
      expect(r.isDecisionRoute).toBe(true);
      expect(r.effectiveFamily).toBe("decision");
      expect(r.source).toBe("isDecisionSession_flag");
    });
  });

  describe("routeProfile as secondary signal (new v2 — Task #1957)", () => {
    it("routeProfile decision family fills in when lockedRouteFamily is null and flag is false", () => {
      const r = resolveCanonicalRouteAuthority({
        lockedRouteFamily: null,
        isDecisionSession: false,
        routeProfile: "decision_ethics_tradeoff",
      });
      expect(r.isDecisionRoute).toBe(true);
      expect(r.source).toBe("routeProfile_derived");
      expect(r.resolvedViaRouteProfile).toBe(true);
      expect(r.resolvedRouteProfile).toBe("decision_ethics_tradeoff");
    });

    it("routeProfile non-decision family fills in when lockedRouteFamily is null and flag is false", () => {
      const r = resolveCanonicalRouteAuthority({
        lockedRouteFamily: null,
        isDecisionSession: false,
        routeProfile: "personal_advisory_reflection",
      });
      expect(r.isDecisionRoute).toBe(false);
      expect(r.source).toBe("routeProfile_derived");
      expect(r.resolvedViaRouteProfile).toBe(true);
    });

    it("lockedRouteFamily takes precedence over routeProfile", () => {
      const r = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "personal_advisory_reflection",
        isDecisionSession: false,
        routeProfile: "strategic_decision",
      });
      expect(r.isDecisionRoute).toBe(false);
      expect(r.source).toBe("lockedRouteFamily");
      expect(r.resolvedViaRouteProfile).toBe(false);
    });

    it("resolvedRouteProfile is set when routeProfile is provided", () => {
      const r = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "strategic_decision",
        isDecisionSession: true,
        routeProfile: "strategic_decision",
      });
      expect(r.resolvedRouteProfile).toBe("strategic_decision");
    });

    it("resolvedRouteProfile is null when routeProfile is not provided", () => {
      const r = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "strategic_decision",
        isDecisionSession: false,
      });
      expect(r.resolvedRouteProfile).toBeNull();
    });
  });

  describe("effectiveFamily field", () => {
    it("returns the locked family when present", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "strategic_decision", isDecisionSession: true });
      expect(r.effectiveFamily).toBe("strategic_decision");
    });

    it("returns decision fallback when lockedRouteFamily is absent and isDecisionSession=true", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: null, isDecisionSession: true });
      expect(r.effectiveFamily).toBe("decision");
    });
  });

  describe("v2 interface fields: questionShape, consumerName", () => {
    it("consumerName is threaded through to the result", () => {
      const r = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "personal_advisory_reflection",
        isDecisionSession: false,
        consumerName: "delivery_gate",
      });
      expect(r.consumerName).toBe("delivery_gate");
    });

    it("questionShape is threaded through to the result", () => {
      const r = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "personal_advisory_reflection",
        isDecisionSession: false,
        questionShape: "relational_dilemma",
      });
      expect(r.questionShape).toBe("relational_dilemma");
    });

    it("consumerName is null when not provided", () => {
      const r = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "general",
        isDecisionSession: false,
      });
      expect(r.consumerName).toBeNull();
    });

    it("questionShape is null when not provided", () => {
      const r = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "general",
        isDecisionSession: false,
      });
      expect(r.questionShape).toBeNull();
    });

    it("conflictDetail includes consumerName and questionShape context when provided", () => {
      const r = resolveCanonicalRouteAuthority({
        lockedRouteFamily: "personal_advisory_reflection",
        isDecisionSession: true,
        consumerName: "spine_enforcement_gate",
        questionShape: "relational_dilemma",
      });
      expect(r.conflictDetected).toBe(true);
      expect(r.conflictDetail).toContain("spine_enforcement_gate");
    });
  });

  describe("conflict detection precision — no false positives", () => {
    it("no conflict when lockedRouteFamily is decision and isDecisionSession=true", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "strategic_decision", isDecisionSession: true });
      expect(r.conflictDetected).toBe(false);
      expect(r.conflictDetail).toBeNull();
    });

    it("no conflict when lockedRouteFamily is non-decision and isDecisionSession=false", () => {
      const r = resolveCanonicalRouteAuthority({ lockedRouteFamily: "general", isDecisionSession: false });
      expect(r.conflictDetected).toBe(false);
    });

    it("no conflict when lockedRouteFamily is absent regardless of isDecisionSession", () => {
      const r1 = resolveCanonicalRouteAuthority({ lockedRouteFamily: null, isDecisionSession: true });
      const r2 = resolveCanonicalRouteAuthority({ lockedRouteFamily: null, isDecisionSession: false });
      expect(r1.conflictDetected).toBe(false);
      expect(r2.conflictDetected).toBe(false);
    });
  });
});

// ---------------------------------------------------------------------------
// getEffectivePhaseClassification / isRequiredPhaseForRoute — Task #1957
// ---------------------------------------------------------------------------

describe("getEffectivePhaseClassification — PAR phase_21 guard", () => {
  it("phase_21 on PAR route → OPTIONAL_ENHANCEMENT_PHASE", () => {
    const parAuth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "personal_advisory_reflection",
      isDecisionSession: false,
    });
    const classification = getEffectivePhaseClassification("phase_21", parAuth);
    expect(classification).toBe("OPTIONAL_ENHANCEMENT_PHASE");
  });

  it("phase_21 on decision route → REQUIRED_ENFORCEMENT_PHASE", () => {
    const decAuth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "strategic_decision",
      isDecisionSession: true,
    });
    const classification = getEffectivePhaseClassification("phase_21", decAuth);
    expect(classification).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });

  it("phase_21 on PAR with stale isDecisionSession=true → OPTIONAL (PAR wins)", () => {
    const parAuth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "personal_advisory_reflection",
      isDecisionSession: true,
    });
    const classification = getEffectivePhaseClassification("phase_21", parAuth);
    expect(classification).toBe("OPTIONAL_ENHANCEMENT_PHASE");
  });

  it("phase_21 on general route → REQUIRED (guard is PAR/isPersonalAdvisory-specific only)", () => {
    // The phase_21 guard fires only when isPersonalAdvisory===true.
    // General route does not set isPersonalAdvisory, so phase_21 stays REQUIRED.
    const generalAuth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "general",
      isDecisionSession: false,
    });
    expect(getEffectivePhaseClassification("phase_21", generalAuth)).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });

  it("phase_21 on research_analysis_evidence → OPTIONAL for non-decision advisory routes", () => {
    // Same as general: isPersonalAdvisory is false for RAE, so phase_21 stays REQUIRED.
    const raeAuth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "research_analysis_evidence",
      isDecisionSession: false,
    });
    expect(getEffectivePhaseClassification("phase_21", raeAuth)).toBe("OPTIONAL_ENHANCEMENT_PHASE");
  });

  it("non-decision-specific phase on PAR → classification unchanged (REQUIRED stays REQUIRED)", () => {
    const parAuth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "personal_advisory_reflection",
      isDecisionSession: false,
    });
    // phase_9 is a REQUIRED enforcement phase on all routes including PAR
    const classification = getEffectivePhaseClassification("phase_9", parAuth);
    expect(classification).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });

  it("non-decision-specific optional phase on decision route → stays OPTIONAL", () => {
    const decAuth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "strategic_decision",
      isDecisionSession: true,
    });
    // phase_12 is an OPTIONAL_ENHANCEMENT_PHASE on all routes
    const classification = getEffectivePhaseClassification("phase_12", decAuth);
    expect(classification).toBe("OPTIONAL_ENHANCEMENT_PHASE");
  });
});

describe("isRequiredPhaseForRoute — PAR phase_21 guard", () => {
  const parAuth = resolveCanonicalRouteAuthority({
    lockedRouteFamily: "personal_advisory_reflection",
    isDecisionSession: true,
  });
  const decAuth = resolveCanonicalRouteAuthority({
    lockedRouteFamily: "strategic_decision",
    isDecisionSession: true,
  });

  it("phase_21 is NOT required on PAR route", () => {
    expect(isRequiredPhaseForRoute("phase_21", parAuth)).toBe(false);
  });

  it("phase_21 IS required on decision route", () => {
    expect(isRequiredPhaseForRoute("phase_21", decAuth)).toBe(true);
  });

  it("phase_9 is required on both PAR and decision routes", () => {
    expect(isRequiredPhaseForRoute("phase_9", parAuth)).toBe(true);
    expect(isRequiredPhaseForRoute("phase_9", decAuth)).toBe(true);
  });

  it("phase_21 guard covers non-decision advisory routes — relational_emotional is optional", () => {
    // The guard demotes phase_21 only when isPersonalAdvisory===true (PAR family only).
    // Other non-decision families (relational_emotional, career_reflective, etc.)
    // do not qualify — their phase_21 classification follows the static registry.
    const relAuth = resolveCanonicalRouteAuthority({
      lockedRouteFamily: "relational_emotional",
      isDecisionSession: true,
    });
    expect(isRequiredPhaseForRoute("phase_21", relAuth)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// delivery-gate PAR behaviour — Task #1957 integration check
// ---------------------------------------------------------------------------

describe("runDeliveryGate — PAR sessions not blocked by decision gate", () => {
  it("PAR with synthesized output → passed=true (isDecisionSession stale flag does not block)", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "Here is the personal advice for your situation.",
      publicDecisionOutput: null,
      isDecisionSession: true,
      lockedRouteFamily: "personal_advisory_reflection",
      sessionFailed: false,
      routeProfile: "personal_advisory_reflection",
    });
    expect(result.passed).toBe(true);
  });

  it("true decision session with complete publicDecisionOutput → passed=true (unchanged behaviour)", () => {
    // Must include all required decision fields: Decision, RATIONALE, PRIMARY FAILURE CONDITION, NEXT 3 ACTIONS
    const completeDecisionOutput = [
      "DECISION: Option A is the better choice based on analysis.",
      "RATIONALE: Option A outperforms on the three key criteria examined.",
      "PRIMARY FAILURE CONDITION: This decision is wrong if the market shifts significantly.",
      "NEXT 3 ACTIONS: 1. Implement Option A. 2. Monitor risk signals. 3. Review in 90 days.",
    ].join("\n");
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "The recommended decision is Option A.",
      publicDecisionOutput: completeDecisionOutput,
      isDecisionSession: true,
      lockedRouteFamily: "strategic_decision",
      sessionFailed: false,
      routeProfile: "strategic_decision",
    });
    expect(result.passed).toBe(true);
  });

  it("hardlocked PAR session → passed=false regardless", () => {
    const result = runDeliveryGate({
      isHardlocked: true,
      synthesizedOutput: "Some output.",
      publicDecisionOutput: null,
      isDecisionSession: false,
      lockedRouteFamily: "personal_advisory_reflection",
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
  });

  it("PAR with no synthesized output → passed=false (no output is not a PAR-specific fix)", () => {
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: null,
      publicDecisionOutput: null,
      isDecisionSession: true,
      lockedRouteFamily: "personal_advisory_reflection",
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
  });
});
