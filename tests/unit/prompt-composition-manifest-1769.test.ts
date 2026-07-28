import { describe, it, expect } from "vitest";
import {
  buildPromptCompositionManifest,
  buildAuthoritativeGoverningBlock,
  type PromptCompositionManifest,
} from "../../server/lib/runtime/final-answer-synthesizer";
import type { SynthesisInput } from "../../server/lib/runtime/final-answer-synthesizer";

// ── minimal SynthesisInput fixture ───────────────────────────────────────────

function makeInput(overrides: Partial<SynthesisInput> = {}): SynthesisInput {
  return {
    sessionId: 42,
    userInput: "Should I proceed?",
    originalUserInput: "Should I proceed?",
    phaseOutputs: [{ phaseId: "phase_1", output: "Yes, because X." }],
    lockedRouteFamily: null,
    routeProfile: null,
    authoritativeSynthesisState: null,
    inputContentType: "Factual",
    governorTier: null,
    ...overrides,
  } as SynthesisInput;
}

// ── minimal AuthoritativeSynthesisState fixture ───────────────────────────────

function makeASS(overrides: Record<string, unknown> = {}) {
  return {
    governing: {
      finalDecision: "Proceed with Plan A",
      dominantConstraint: "Irreversible capital commitment",
      primaryRisk: null,
      reversalThreshold: null,
      stabilityVerdict: null,
      confidenceScore: null,
      recommendedAction: null,
    },
    domain: { decisionType: "binary", voiceProfile: null },
    support: { selectedPhaseExcerpts: ["excerpt 1"] },
    symbolic: { toneCode: null },
    synthesisAuthority: {
      cannotCertifyReasons: [],
      confidenceTier: "high",
    },
    ...overrides,
  };
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("buildPromptCompositionManifest — Task #1769", () => {
  describe("builderUsed dispatch", () => {
    it("returns personal_advisory_reflection for that route family", () => {
      const m = buildPromptCompositionManifest(makeInput({ lockedRouteFamily: "personal_advisory_reflection" }));
      expect(m.builderUsed).toBe("personal_advisory_reflection");
    });

    it("returns decision_ethics_tradeoff for that route family", () => {
      const m = buildPromptCompositionManifest(makeInput({ lockedRouteFamily: "decision_ethics_tradeoff" }));
      expect(m.builderUsed).toBe("decision_ethics_tradeoff");
    });

    it("returns research_analysis_evidence for that route family", () => {
      const m = buildPromptCompositionManifest(makeInput({ lockedRouteFamily: "research_analysis_evidence" }));
      expect(m.builderUsed).toBe("research_analysis_evidence");
    });

    it("returns symbolic_creative_platform for that route family", () => {
      const m = buildPromptCompositionManifest(makeInput({ lockedRouteFamily: "symbolic_creative_platform" }));
      expect(m.builderUsed).toBe("symbolic_creative_platform");
    });

    it("falls back to routeProfile when lockedRouteFamily is unrecognised", () => {
      const m = buildPromptCompositionManifest(
        makeInput({ lockedRouteFamily: "unknown_route", routeProfile: "research_analysis_evidence" }),
      );
      expect(m.builderUsed).toBe("research_analysis_evidence");
    });

    it("returns generic when both ids are absent", () => {
      const m = buildPromptCompositionManifest(makeInput({ lockedRouteFamily: null, routeProfile: null }));
      expect(m.builderUsed).toBe("generic");
    });
  });

  describe("ASSActive", () => {
    it("is false when authoritativeSynthesisState is null", () => {
      const m = buildPromptCompositionManifest(makeInput({ authoritativeSynthesisState: null }));
      expect(m.ASSActive).toBe(false);
    });

    it("is false when ASS has no governing fields", () => {
      const m = buildPromptCompositionManifest(
        makeInput({
          authoritativeSynthesisState: makeASS({
            governing: {
              finalDecision: "",
              dominantConstraint: "",
              primaryRisk: null,
              reversalThreshold: null,
              stabilityVerdict: null,
              confidenceScore: null,
              recommendedAction: null,
            },
          }) as unknown as SynthesisInput["authoritativeSynthesisState"],
        }),
      );
      expect(m.ASSActive).toBe(false);
    });

    it("is true when ASS has valid governing fields", () => {
      const m = buildPromptCompositionManifest(
        makeInput({
          authoritativeSynthesisState: makeASS() as unknown as SynthesisInput["authoritativeSynthesisState"],
        }),
      );
      expect(m.ASSActive).toBe(true);
    });
  });

  describe("governingBlockInjected / dominantConstraintInjected", () => {
    it("both false when ASS is inactive", () => {
      const m = buildPromptCompositionManifest(makeInput());
      expect(m.governingBlockInjected).toBe(false);
      expect(m.dominantConstraintInjected).toBe(false);
    });

    it("governingBlockInjected true when ASS has a finalDecision", () => {
      const m = buildPromptCompositionManifest(
        makeInput({ authoritativeSynthesisState: makeASS() as unknown as SynthesisInput["authoritativeSynthesisState"] }),
      );
      expect(m.governingBlockInjected).toBe(true);
    });

    it("dominantConstraintInjected true when dominantConstraint is populated", () => {
      const m = buildPromptCompositionManifest(
        makeInput({ authoritativeSynthesisState: makeASS() as unknown as SynthesisInput["authoritativeSynthesisState"] }),
      );
      expect(m.dominantConstraintInjected).toBe(true);
    });

    it("dominantConstraintInjected false when dominantConstraint is empty", () => {
      const m = buildPromptCompositionManifest(
        makeInput({
          authoritativeSynthesisState: makeASS({
            governing: {
              finalDecision: "Proceed",
              dominantConstraint: "",
              primaryRisk: null,
              reversalThreshold: null,
              stabilityVerdict: null,
              confidenceScore: null,
              recommendedAction: null,
            },
          }) as unknown as SynthesisInput["authoritativeSynthesisState"],
        }),
      );
      expect(m.dominantConstraintInjected).toBe(false);
    });
  });

  describe("fixed / invariant fields", () => {
    it("discardMode is always null", () => {
      const m = buildPromptCompositionManifest(makeInput());
      expect(m.discardMode).toBeNull();
    });

    it("secondaryFramesPreserved is always 0", () => {
      const m = buildPromptCompositionManifest(makeInput());
      expect(m.secondaryFramesPreserved).toBe(0);
    });

    it("boundedSymbolicBlockInjected is always false", () => {
      const m = buildPromptCompositionManifest(makeInput());
      expect(m.boundedSymbolicBlockInjected).toBe(false);
    });
  });

  describe("toneFramingInjected", () => {
    it("false when ASS is null", () => {
      const m = buildPromptCompositionManifest(makeInput());
      expect(m.toneFramingInjected).toBe(false);
    });

    it("false when ASS has no toneCode", () => {
      const m = buildPromptCompositionManifest(
        makeInput({ authoritativeSynthesisState: makeASS() as unknown as SynthesisInput["authoritativeSynthesisState"] }),
      );
      expect(m.toneFramingInjected).toBe(false);
    });

    it("true when toneCode is set", () => {
      const m = buildPromptCompositionManifest(
        makeInput({
          authoritativeSynthesisState: makeASS({
            symbolic: { toneCode: "empathetic" },
          }) as unknown as SynthesisInput["authoritativeSynthesisState"],
        }),
      );
      expect(m.toneFramingInjected).toBe(true);
    });
  });

  describe("routePolicyUsed", () => {
    it("is conditional for personal_advisory_reflection", () => {
      const m = buildPromptCompositionManifest(makeInput({ lockedRouteFamily: "personal_advisory_reflection" }));
      expect(m.routePolicyUsed).toBe("conditional");
    });

    it("is embed_uncertainty for decision_ethics_tradeoff", () => {
      const m = buildPromptCompositionManifest(makeInput({ lockedRouteFamily: "decision_ethics_tradeoff" }));
      expect(m.routePolicyUsed).toBe("embed_uncertainty");
    });

    it("is open for symbolic_creative_platform", () => {
      const m = buildPromptCompositionManifest(makeInput({ lockedRouteFamily: "symbolic_creative_platform" }));
      expect(m.routePolicyUsed).toBe("open");
    });

    it("is null for generic route", () => {
      const m = buildPromptCompositionManifest(makeInput({ lockedRouteFamily: null, routeProfile: null }));
      expect(m.routePolicyUsed).toBeNull();
    });
  });

  describe("buildAuthoritativeGoverningBlock — Task #2535 defensive guards", () => {
    it("does not throw when synthesisAuthority is missing entirely", () => {
      const ass = makeASS({ synthesisAuthority: undefined }) as unknown as SynthesisInput["authoritativeSynthesisState"];
      expect(() => buildAuthoritativeGoverningBlock(ass!)).not.toThrow();
    });

    it("does not throw when synthesisAuthority.cannotCertifyReasons is missing", () => {
      const ass = makeASS({
        synthesisAuthority: { confidenceTier: "high" },
      }) as unknown as SynthesisInput["authoritativeSynthesisState"];
      expect(() => buildAuthoritativeGoverningBlock(ass!)).not.toThrow();
    });

    it("does not throw when synthesisAuthority.governingSource and authorityLevel are missing", () => {
      const ass = makeASS({
        synthesisAuthority: { cannotCertifyReasons: [] },
      }) as unknown as SynthesisInput["authoritativeSynthesisState"];
      expect(() => buildAuthoritativeGoverningBlock(ass!)).not.toThrow();
    });

    it("renders 'unknown / unknown' authority line when governingSource and authorityLevel are absent", () => {
      const ass = makeASS({
        synthesisAuthority: { cannotCertifyReasons: [] },
      }) as unknown as SynthesisInput["authoritativeSynthesisState"];
      const block = buildAuthoritativeGoverningBlock(ass!);
      expect(block).toContain("[AUTHORITY]: unknown / unknown");
    });

    it("treats missing cannotCertifyReasons as empty — no GAPS line emitted", () => {
      const ass = makeASS({
        synthesisAuthority: { governingSource: "validated_phase_outputs", authorityLevel: "high" },
      }) as unknown as SynthesisInput["authoritativeSynthesisState"];
      const block = buildAuthoritativeGoverningBlock(ass!);
      expect(block).not.toContain("[GAPS]");
    });

    it("still emits GAPS line when cannotCertifyReasons is populated", () => {
      const ass = makeASS({
        synthesisAuthority: { cannotCertifyReasons: ["generic_dominant_constraint"], governingSource: "validated_phase_outputs", authorityLevel: "high" },
      }) as unknown as SynthesisInput["authoritativeSynthesisState"];
      const block = buildAuthoritativeGoverningBlock(ass!);
      expect(block).toContain("[GAPS]: generic_dominant_constraint");
    });

    it("marks dominant constraint LOW CONFIDENCE when cannotCertifyReasons contains generic_dominant_constraint", () => {
      const ass = makeASS({
        synthesisAuthority: { cannotCertifyReasons: ["generic_dominant_constraint"] },
      }) as unknown as SynthesisInput["authoritativeSynthesisState"];
      const block = buildAuthoritativeGoverningBlock(ass!);
      expect(block).toContain("[DOMINANT CONSTRAINT — LOW CONFIDENCE]");
    });
  });

  describe("no-mutation contract", () => {
    it("calling the function twice on identical input yields identical output", () => {
      const input = makeInput({ lockedRouteFamily: "research_analysis_evidence" });
      const m1 = buildPromptCompositionManifest(input);
      const m2 = buildPromptCompositionManifest(input);
      expect(m1).toEqual(m2);
    });

    it("manifest contains exactly the documented fields and no extras", () => {
      const m = buildPromptCompositionManifest(makeInput());
      const keys = Object.keys(m).sort();
      const expected: Array<keyof PromptCompositionManifest> = [
        "ASSActive",
        "boundedSymbolicBlockInjected",
        "builderUsed",
        "coreReadLabels",
        "discardBlockInjected",
        "discardMode",
        "dominantConstraintInjected",
        "governingBlockInjected",
        "routePolicyUsed",
        "routeShellFamily",
        "routeShellFallbackReason",
        "routeShellFallbackUsed",
        "secondaryFramesPreserved",
        "symbolicBlockInjected",
        "toneFramingInjected",
        "usedGenericShell",
      ];
      expect(keys).toEqual(expected.sort());
    });
  });
});
