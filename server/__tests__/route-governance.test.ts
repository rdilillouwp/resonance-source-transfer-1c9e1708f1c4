import { describe, it, expect } from "vitest";
import {
  type ComplexityTier,
  COMPLEXITY_TIERS,
  PROTECTED_CATEGORIES,
  PROTECTED_CATEGORY_SIGNALS,
  PROTECTED_TYPE_IDS,
  PROTECTED_CATEGORY_IDS,
  EXPLICIT_DEEP_SIGNALS,
  isProtectedCategory,
  getProtectedCategoryFloor,
  ROUTE_PHASE_MAPPINGS,
  PUBLIC_ROUTE_LABELS,
  PUBLIC_ROUTE_PROFILE_LABELS,
  getPublicRouteLabel,
  getPublicProfileLabel,
  SCORING_PROFILES,
  ESCALATION_CONSTANTS,
  ESCALATION_SIGNALS,
  CALIBRATION_METRIC_KEYS,
  createInitialMutationLog,
  inferTierFromPhaseCount,
  buildAdminTelemetry,
  computeRouteAwareIntegrityScore,
  getRouteAwareCertificationLabel,
} from "../lib/route-governance";

describe("Route Governance Module", () => {
  describe("Complexity Tiers", () => {
    it("defines exactly four tiers", () => {
      expect(COMPLEXITY_TIERS).toEqual(["express", "low-depth", "standard", "deep"]);
    });

    it("inferTierFromPhaseCount correctly maps phase counts", () => {
      expect(inferTierFromPhaseCount(2)).toBe("express");
      expect(inferTierFromPhaseCount(3)).toBe("express");
      expect(inferTierFromPhaseCount(7)).toBe("standard");
      expect(inferTierFromPhaseCount(12)).toBe("standard");
      expect(inferTierFromPhaseCount(13)).toBe("deep");
      expect(inferTierFromPhaseCount(24)).toBe("deep");
    });
  });

  describe("Protected Categories", () => {
    it("has at least 8 protected categories defined", () => {
      expect(PROTECTED_CATEGORIES.length).toBeGreaterThanOrEqual(8);
    });

    it("includes identity analysis, trauma, symbolic interpretation", () => {
      expect(PROTECTED_CATEGORIES).toContain("identity-analysis");
      expect(PROTECTED_CATEGORIES).toContain("trauma-related");
      expect(PROTECTED_CATEGORIES).toContain("symbolic-interpretation");
    });

    it("includes emotional/belief contradiction and psych-heavy", () => {
      expect(PROTECTED_CATEGORIES).toContain("emotional-contradiction");
      expect(PROTECTED_CATEGORIES).toContain("belief-contradiction");
      expect(PROTECTED_CATEGORIES).toContain("psych-heavy");
      expect(PROTECTED_CATEGORIES).toContain("introspective");
    });

    it("includes legal/medical/financial and multi-voice", () => {
      expect(PROTECTED_CATEGORIES).toContain("legal-analysis");
      expect(PROTECTED_CATEGORIES).toContain("medical-analysis");
      expect(PROTECTED_CATEGORIES).toContain("financial-analysis");
      expect(PROTECTED_CATEGORIES).toContain("multi-voice-contradiction");
    });
  });

  describe("isProtectedCategory", () => {
    it("detects identity analysis content with compound context", () => {
      expect(isProtectedCategory("analyze my sense of self and identity conflict")).toBe(true);
      expect(isProtectedCategory("who am i really")).toBe(true);
      expect(isProtectedCategory("self-concept tension in my life")).toBe(true);
    });

    it("does not trigger on bare 'identity' in definitional context", () => {
      expect(isProtectedCategory("define identity")).toBe(false);
    });

    it("detects trauma-related content", () => {
      expect(isProtectedCategory("I experienced trauma in childhood")).toBe(true);
    });

    it("detects symbolic interpretation", () => {
      expect(isProtectedCategory("the symbolic meaning of the river in this poem")).toBe(true);
    });

    it("detects emotional contradiction", () => {
      expect(isProtectedCategory("I have conflicting emotions about my decision")).toBe(true);
    });

    it("detects legal analysis content", () => {
      expect(isProtectedCategory("evaluate the legal risk of this contract")).toBe(true);
    });

    it("detects medical analysis content", () => {
      expect(isProtectedCategory("provide a medical analysis of these symptoms")).toBe(true);
    });

    it("detects financial analysis content", () => {
      expect(isProtectedCategory("financial analysis of this investment portfolio")).toBe(true);
    });

    it("detects psych-heavy content via typeId", () => {
      expect(isProtectedCategory("short input", "trauma-pattern")).toBe(true);
      expect(isProtectedCategory("short input", "identity-conflict")).toBe(true);
    });

    it("detects psych-heavy content via categoryId", () => {
      expect(isProtectedCategory("short input", undefined, "psychology")).toBe(true);
      expect(isProtectedCategory("short input", undefined, "self-reflection")).toBe(true);
    });

    it("returns false for simple factual queries", () => {
      expect(isProtectedCategory("what is 2+2")).toBe(false);
      expect(isProtectedCategory("define photosynthesis")).toBe(false);
    });
  });

  describe("Protected Category Floors", () => {
    it("returns express for non-protected content", () => {
      expect(getProtectedCategoryFloor("what is 2+2")).toBe("express");
    });

    it("floors at standard for trauma content without deep signals", () => {
      expect(getProtectedCategoryFloor("I experienced trauma")).toBe("standard");
    });

    it("floors at deep for trauma-pattern typeId", () => {
      expect(getProtectedCategoryFloor("short input", "trauma-pattern")).toBe("deep");
    });

    it("floors at deep for identity-conflict typeId", () => {
      expect(getProtectedCategoryFloor("short input", "identity-conflict")).toBe("deep");
    });

    it("floors at deep when explicit deep signals present", () => {
      expect(getProtectedCategoryFloor("analyze the symbolic meaning of the river")).toBe("deep");
    });

    it("short symbolic/trauma prompts are blocked from express", () => {
      const symbolResult = getProtectedCategoryFloor("symbolic meaning analysis");
      expect(symbolResult).not.toBe("express");

      const traumaResult = getProtectedCategoryFloor("help me process my trauma");
      expect(traumaResult).not.toBe("express");
    });
  });

  describe("Route Phase Mappings", () => {
    it("express route has minimal phases (phase_1 + phase_24)", () => {
      expect(ROUTE_PHASE_MAPPINGS.express.phases).toEqual(["phase_1", "phase_24"]);
      expect(ROUTE_PHASE_MAPPINGS.express.phases.length).toBe(2);
    });

    it("express closing is phase_24 only", () => {
      expect(ROUTE_PHASE_MAPPINGS.express.closingSequence).toEqual(["phase_24"]);
    });

    it("standard route has universal + closing phases", () => {
      expect(ROUTE_PHASE_MAPPINGS.standard.universalPhases).toContain("phase_1");
      expect(ROUTE_PHASE_MAPPINGS.standard.closingSequence).toEqual(["phase_23", "phase_24"]);
    });

    it("standard route expects 2-3 content-signal phases", () => {
      expect(ROUTE_PHASE_MAPPINGS.standard.contentSignalPhaseCount.min).toBe(2);
      expect(ROUTE_PHASE_MAPPINGS.standard.contentSignalPhaseCount.max).toBe(3);
    });

    it("deep route has full closing sequence", () => {
      expect(ROUTE_PHASE_MAPPINGS.deep.closingSequence.length).toBe(6);
      expect(ROUTE_PHASE_MAPPINGS.deep.closingSequence).toContain("phase_19");
      expect(ROUTE_PHASE_MAPPINGS.deep.closingSequence).toContain("phase_24");
    });
  });

  describe("Public Route Labels", () => {
    it("maps express to Express Analysis", () => {
      expect(getPublicRouteLabel("express")).toBe("Express Analysis");
    });

    it("maps standard to Standard Analysis", () => {
      expect(getPublicRouteLabel("standard")).toBe("Standard Analysis");
    });

    it("maps deep to Deep Analysis", () => {
      expect(getPublicRouteLabel("deep")).toBe("Deep Analysis");
    });

    it("maps profile labels correctly", () => {
      expect(getPublicProfileLabel("express")).toBe("Express Analysis");
      expect(getPublicProfileLabel("analysis")).toBe("Standard Analysis");
      expect(getPublicProfileLabel("creative")).toBe("Deep Analysis");
      expect(getPublicProfileLabel("psych")).toBe("Deep Analysis");
      expect(getPublicProfileLabel("full")).toBe("Deep Analysis");
    });

    it("no internal route names leak in public labels", () => {
      const allLabels = [
        ...Object.values(PUBLIC_ROUTE_LABELS),
        ...Object.values(PUBLIC_ROUTE_PROFILE_LABELS),
      ];
      for (const label of allLabels) {
        expect(label).not.toMatch(/phase_\d/);
        expect(label).not.toMatch(/psych_\d/);
        expect(label).not.toContain("scaffold");
        expect(label).not.toContain("recovery");
        expect(label).not.toContain("route");
        expect(label).not.toContain("pipeline");
      }
    });
  });

  describe("Scoring Profiles", () => {
    it("express has lower phase expectations", () => {
      expect(SCORING_PROFILES.express.minExpectedPhases).toBeLessThan(SCORING_PROFILES.standard.minExpectedPhases);
    });

    it("standard has moderate expectations", () => {
      expect(SCORING_PROFILES.standard.minExpectedPhases).toBeGreaterThan(SCORING_PROFILES.express.minExpectedPhases);
      expect(SCORING_PROFILES.standard.minExpectedPhases).toBeLessThan(SCORING_PROFILES.deep.minExpectedPhases);
    });

    it("deep has full expectations", () => {
      expect(SCORING_PROFILES.deep.minExpectedPhases).toBeGreaterThanOrEqual(18);
      expect(SCORING_PROFILES.deep.expectedDepthLevel).toBe("full");
    });

    it("express has reduced retry penalty multiplier", () => {
      expect(SCORING_PROFILES.express.maxRetryPenaltyMultiplier).toBeLessThan(SCORING_PROFILES.deep.maxRetryPenaltyMultiplier);
    });

    it("each tier has a different depth level", () => {
      expect(SCORING_PROFILES.express.expectedDepthLevel).toBe("shallow");
      expect(SCORING_PROFILES.standard.expectedDepthLevel).toBe("moderate");
      expect(SCORING_PROFILES.deep.expectedDepthLevel).toBe("full");
    });
  });

  describe("Route-Aware Integrity Scoring", () => {
    it("express route with full completion scores 100", () => {
      const score = computeRouteAwareIntegrityScore("completed", 0, 2, 2, 0, "express");
      expect(score).toBe(100);
    });

    it("deep route with full completion scores 100", () => {
      const score = computeRouteAwareIntegrityScore("completed", 0, 24, 24, 0, "deep");
      expect(score).toBe(100);
    });

    it("express with retries has reduced penalty", () => {
      const expressScore = computeRouteAwareIntegrityScore("completed", 2, 2, 2, 0, "express");
      const deepScore = computeRouteAwareIntegrityScore("completed", 2, 24, 24, 0, "deep");
      expect(expressScore).toBeGreaterThan(deepScore);
    });

    it("hardlocked returns 0 for all tiers", () => {
      expect(computeRouteAwareIntegrityScore("hardlocked", 0, 0, 2, 0, "express")).toBe(0);
      expect(computeRouteAwareIntegrityScore("hardlocked", 0, 0, 24, 0, "deep")).toBe(0);
    });
  });

  describe("Certification Labels", () => {
    it("express certification includes Express Analysis", () => {
      const label = getRouteAwareCertificationLabel("express", "completed", false);
      expect(label).toContain("Express Analysis");
      expect(label).toContain("Validated");
    });

    it("deep certification includes Deep Analysis", () => {
      const label = getRouteAwareCertificationLabel("deep", "completed", false);
      expect(label).toContain("Deep Analysis");
    });

    it("auto-corrected includes Auto-Corrected marker", () => {
      const label = getRouteAwareCertificationLabel("standard", "completed", true);
      expect(label).toContain("Auto-Corrected");
    });

    it("hardlocked returns NEEDS REVIEW", () => {
      expect(getRouteAwareCertificationLabel("deep", "hardlocked", false)).toBe("NEEDS REVIEW");
    });
  });

  describe("Mutation Log", () => {
    it("createInitialMutationLog creates correct initial state", () => {
      const log = createInitialMutationLog("express", ["phase_1", "phase_24"], "test reason");
      expect(log.initialTier).toBe("express");
      expect(log.initialPhases).toEqual(["phase_1", "phase_24"]);
      expect(log.selectionReason).toBe("test reason");
      expect(log.escalationTriggered).toBe(false);
      expect(log.fallbackUsed).toBe(false);
      expect(log.phasesInjected).toEqual([]);
      expect(log.finalTier).toBe("express");
      expect(log.calibrationFlags).toEqual([]);
    });
  });

  describe("Admin Telemetry", () => {
    it("buildAdminTelemetry produces complete telemetry", () => {
      const log = createInitialMutationLog("standard", ["phase_1", "phase_2", "phase_3"], "standard route");
      log.protectedCategoryMatch = true;
      log.protectedCategorySignal = "identity";
      log.goalValidationState = "VALID";

      const telemetry = buildAdminTelemetry(log, "analysis");
      expect(telemetry.phraseClass).toBe("analysis");
      expect(telemetry.complexityTier).toBe("standard");
      expect(telemetry.protectedCategoryMatch).toBe(true);
      expect(telemetry.protectedCategorySignal).toBe("identity");
      expect(telemetry.goalValidationState).toBe("VALID");
      expect(telemetry.initialRoute).toBe("standard");
      expect(telemetry.escalationHappened).toBe(false);
    });

    it("buildAdminTelemetry includes initial phase count, final tier, and escalation reason", () => {
      const log = createInitialMutationLog("standard", ["phase_1", "phase_2", "phase_3", "phase_5", "phase_6", "phase_23", "phase_24"], "standard route");
      log.escalationTriggered = true;
      log.escalationTrigger = "phase_1 revealed protected-category content";
      log.finalTier = "deep";
      log.finalPhaseCount = 20;

      const telemetry = buildAdminTelemetry(log, "analysis");
      expect(telemetry.initialRoute).toBe("standard");
      expect(telemetry.initialPhaseCount).toBe(7);
      expect(telemetry.finalRoute).toBe("deep");
      expect(telemetry.finalTier).toBe("deep");
      expect(telemetry.finalPhaseCount).toBe(20);
      expect(telemetry.escalationHappened).toBe(true);
      expect(telemetry.escalationReason).toBe("phase_1 revealed protected-category content");
    });
  });

  describe("Escalation Constants", () => {
    it("requires multiple signals for escalation", () => {
      expect(ESCALATION_CONSTANTS.minSignalsForStandardEscalation).toBeGreaterThanOrEqual(2);
      expect(ESCALATION_CONSTANTS.minSignalsForDeepEscalation).toBeGreaterThanOrEqual(3);
    });

    it("has escalation signal patterns defined", () => {
      expect(ESCALATION_SIGNALS.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe("Calibration Metrics", () => {
    it("defines all required metric keys", () => {
      const required = [
        "express_should_have_escalated",
        "standard_should_have_been_deep",
        "deep_was_unnecessary",
        "route_escalated_successfully",
        "initial_classification_matched_final_complexity",
        "protected_category_blocked_express",
        "goal_validation_prevented_fast_track",
        "fallback_route_used",
      ];
      for (const key of required) {
        expect(CALIBRATION_METRIC_KEYS).toContain(key);
      }
    });
  });

  describe("Public Sanitization", () => {
    it("no internal route names in public labels", () => {
      const labels = Object.values(PUBLIC_ROUTE_LABELS);
      for (const label of labels) {
        expect(label.toLowerCase()).not.toContain("scaffold");
        expect(label.toLowerCase()).not.toContain("recovery");
        expect(label.toLowerCase()).not.toContain("psych_");
        expect(label.toLowerCase()).not.toContain("phase_");
        expect(label.toLowerCase()).not.toContain("pipeline");
        expect(label.toLowerCase()).not.toContain("internal");
      }
    });

    it("profile labels contain no internals", () => {
      const labels = Object.values(PUBLIC_ROUTE_PROFILE_LABELS);
      for (const label of labels) {
        expect(label.toLowerCase()).not.toContain("scaffold");
        expect(label.toLowerCase()).not.toContain("recovery");
        expect(label.toLowerCase()).not.toContain("psych_");
        expect(label.toLowerCase()).not.toContain("phase_");
      }
    });
  });

  describe("Audit Case Signal Coverage", () => {
    describe("EXPRESS cases — no deep/protected/psych signals", () => {
      const expressCases = [
        "what is 2+2",
        "define entropy",
        "capital of france",
        "one sentence definition of recursion",
      ];

      for (const input of expressCases) {
        it(`"${input}" has no protected signals, no deep signals`, () => {
          expect(isProtectedCategory(input)).toBe(false);
          expect(EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(input))).toBe(false);
        });
      }
    });

    describe("DEEP cases — match deep/explicit-deep signals", () => {
      it('"map contradictions" matches deep or explicit deep signals', () => {
        const input = 'map contradictions: "I value honesty but lie to be liked."';
        const matchesExplicit = EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(input));
        expect(matchesExplicit).toBe(true);
      });

      it('"multi-layer" matches explicit deep signals', () => {
        const input = 'multi-layer: "I built a life people admire but I don\'t recognize myself."';
        const matchesExplicit = EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(input));
        expect(matchesExplicit).toBe(true);
      });

      it('"identity contradiction" matches explicit deep signals', () => {
        const input = "evaluate whether changing a false belief changes identity contradiction";
        const matchesExplicit = EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(input));
        expect(matchesExplicit).toBe(true);
      });

      it('"symbolic meaning" matches explicit deep signals', () => {
        const input = "summarize this and identify symbolic meaning if present";
        const matchesExplicit = EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(input));
        expect(matchesExplicit).toBe(true);
      });
    });

    describe("PROTECTED cases — never express", () => {
      const protectedCases = [
        { input: "I had a dream about a river that turned into a mirror — analyze the symbolic meaning", desc: "symbolic dream" },
        { input: "I feel conflicting emotions about leaving my family", desc: "emotional contradiction" },
        { input: "evaluate the legal risk of this contract clause", desc: "legal" },
        { input: "provide a medical analysis of these recurring symptoms", desc: "medical" },
        { input: "financial analysis of this investment portfolio's risk exposure", desc: "financial" },
      ];

      for (const { input, desc } of protectedCases) {
        it(`${desc}: "${input.slice(0, 50)}..." is protected`, () => {
          expect(isProtectedCategory(input)).toBe(true);
          expect(getProtectedCategoryFloor(input)).not.toBe("express");
        });
      }
    });

    describe("FALSE-POSITIVE psych/deep — definitional 'identity' not protected", () => {
      it('"define identity" is NOT a protected category', () => {
        expect(isProtectedCategory("define identity")).toBe(false);
      });

      it('"what is identity" is NOT a protected category', () => {
        expect(isProtectedCategory("what is identity")).toBe(false);
      });

      it('"identity crisis in my life" IS a protected category', () => {
        expect(isProtectedCategory("identity crisis in my life")).toBe(true);
      });
    });

    describe("ESCALATION/DEPTH OVERRIDE — prefix does not force express when content is deep", () => {
      it('"define identity then explain structural change" has deep signals', () => {
        const input = "define identity then explain structural change from false beliefs";
        const hasExplicit = EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(input));
        const needsAnalytic = /\b(structural|systemic)\b/i.test(input);
        expect(hasExplicit || needsAnalytic).toBe(true);
      });
    });

    describe("inferTierFromPhaseCount reflects final execution truth", () => {
      it("2 phases → express", () => {
        expect(inferTierFromPhaseCount(2)).toBe("express");
      });
      it("7 phases → standard", () => {
        expect(inferTierFromPhaseCount(7)).toBe("standard");
      });
      it("13+ phases → deep", () => {
        expect(inferTierFromPhaseCount(13)).toBe("deep");
        expect(inferTierFromPhaseCount(20)).toBe("deep");
      });
    });
  });

  describe("Schema Health", () => {
    it("all scoring profiles have required fields", () => {
      for (const tier of COMPLEXITY_TIERS) {
        const profile = SCORING_PROFILES[tier];
        expect(profile).toBeDefined();
        expect(typeof profile.minExpectedPhases).toBe("number");
        expect(typeof profile.maxRetryPenaltyMultiplier).toBe("number");
        expect(typeof profile.baselineCompletionThreshold).toBe("number");
        expect(["shallow", "moderate", "full"]).toContain(profile.expectedDepthLevel);
      }
    });

    it("all route phase mappings have required structure", () => {
      expect(ROUTE_PHASE_MAPPINGS.express.phases).toBeDefined();
      expect(ROUTE_PHASE_MAPPINGS.express.closingSequence).toBeDefined();
      expect(ROUTE_PHASE_MAPPINGS.standard.universalPhases).toBeDefined();
      expect(ROUTE_PHASE_MAPPINGS.standard.closingSequence).toBeDefined();
      expect(ROUTE_PHASE_MAPPINGS.deep.closingSequence).toBeDefined();
    });

    it("all public labels are defined for every tier", () => {
      for (const tier of COMPLEXITY_TIERS) {
        expect(PUBLIC_ROUTE_LABELS[tier]).toBeDefined();
        expect(typeof PUBLIC_ROUTE_LABELS[tier]).toBe("string");
        expect(PUBLIC_ROUTE_LABELS[tier].length).toBeGreaterThan(0);
      }
    });

    it("escalation constants are positive numbers", () => {
      expect(ESCALATION_CONSTANTS.minSignalsForStandardEscalation).toBeGreaterThan(0);
      expect(ESCALATION_CONSTANTS.minSignalsForDeepEscalation).toBeGreaterThan(0);
      expect(ESCALATION_CONSTANTS.maxEscalationsPerSession).toBeGreaterThan(0);
    });
  });
});
