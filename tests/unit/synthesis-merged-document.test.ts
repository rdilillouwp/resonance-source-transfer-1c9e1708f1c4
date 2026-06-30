import { describe, it, expect, afterEach } from "vitest";
import {
  selectAndBuildSynthesisPrompt,
  type SynthesisInput,
} from "../../server/lib/runtime/final-answer-synthesizer";
import {
  detectSilentlyOmittedHighSeverityTensions,
  buildNonDecisionPersonalAdvisoryBody,
} from "../../server/lib/runtime/final-answer-resolver";
import { compositeDeepContentBlocksCertification } from "../../server/lib/runtime/four-layer-contract";
import { compositeSessionBlocksGroundedPromotion } from "../../server/lib/runtime/finalization-gate";
import {
  MERGED_CAPABILITY_DOCUMENT_VERSION,
  type MergedCapabilityDocument,
  type MergedCapabilityTension,
} from "../../server/lib/runtime/merged-capability-document";
import type { RouteFamilyId } from "../../server/lib/runtime/route-families";
import { featureFlags } from "../../server/lib/runtime/feature-flags";

// Task #2216 (Slice 4/4) — synthesis CONSUMES the MergedCapabilityDocument.
// These tests pin the two flag invariants:
//   1. Flag OFF (or non-composite / absent doc) ⇒ output is byte-for-byte
//      identical whether or not a merged document is supplied.
//   2. Flag ON + composite ⇒ the additive composition is woven in, purely
//      appended to the unchanged primary contract (no dispatch hijack, no
//      bypass of any guard).
// The silent-omission disclosure detector is flag-independent (deterministic,
// no LLM) and is pinned separately.

const FLAG_KEY = "ADDITIVE_CAPABILITY_COMPOSITION_V1";

function setFlag(on: boolean): void {
  if (on) process.env[FLAG_KEY] = "1";
  else delete process.env[FLAG_KEY];
}

afterEach(() => {
  delete process.env[FLAG_KEY];
});

// ── Fixtures ────────────────────────────────────────────────────────────────

function makeCompositeDoc(
  overrides: Partial<MergedCapabilityDocument> = {},
): MergedCapabilityDocument {
  return {
    version: MERGED_CAPABILITY_DOCUMENT_VERSION,
    activeSet: {
      primary: "personal_advisory_reflection",
      activeRouteFamilies: [
        "personal_advisory_reflection",
        "decision_ethics_tradeoff",
        "research_analysis_evidence",
      ],
      activePhaseFamilies: [],
      isComposite: true,
    },
    capabilities: [
      {
        routeFamily: "personal_advisory_reflection",
        isPrimary: true,
        phaseFamilies: [],
        phaseOutputs: [],
      },
      {
        routeFamily: "decision_ethics_tradeoff",
        isPrimary: false,
        phaseFamilies: [],
        phaseOutputs: [
          {
            phaseId: "p_eth",
            phaseFamily: null,
            output: "Weigh fairness and potential harm to others.",
          },
        ],
      },
      {
        routeFamily: "research_analysis_evidence",
        isPrimary: false,
        phaseFamilies: [],
        phaseOutputs: [
          {
            phaseId: "p_res",
            phaseFamily: null,
            output: "Available studies report measured outcomes.",
          },
        ],
      },
    ],
    shared: { phaseOutputs: [] },
    tensions: [],
    phaseOutputCount: 2,
    contentHash: "test-hash-composite",
    ...overrides,
  };
}

function makeNonCompositeDoc(): MergedCapabilityDocument {
  return {
    version: MERGED_CAPABILITY_DOCUMENT_VERSION,
    activeSet: {
      primary: "personal_advisory_reflection",
      activeRouteFamilies: ["personal_advisory_reflection"],
      activePhaseFamilies: [],
      isComposite: false,
    },
    capabilities: [
      {
        routeFamily: "personal_advisory_reflection",
        isPrimary: true,
        phaseFamilies: [],
        phaseOutputs: [],
      },
    ],
    shared: { phaseOutputs: [] },
    tensions: [],
    phaseOutputCount: 0,
    contentHash: "test-hash-noncomposite",
  };
}

function makeTension(
  axis: string,
  severity: MergedCapabilityTension["severity"],
): MergedCapabilityTension {
  return {
    capabilityA: "personal_advisory_reflection",
    capabilityB: "research_analysis_evidence",
    axis,
    severity,
    evidenceRefs: ["p_res"],
  };
}

function makeSynthInput(
  overrides: Partial<SynthesisInput> = {},
): SynthesisInput {
  return {
    originalUserInput:
      "I'm struggling with a personal decision and want to think it through.",
    phaseOutputs: [{ phaseId: "phase_1", output: "Some analysis content." }],
    standardOutput: "Standard baseline output.",
    routeProfile: "personal_advisory_reflection",
    lockedRouteFamily: "personal_advisory_reflection",
    integrityScore: 90,
    totalRetries: 0,
    completionStatus: "complete",
    phaseCount: 1,
    ...overrides,
  };
}

// ── T001: selectAndBuildSynthesisPrompt composition ──────────────────────────

describe("selectAndBuildSynthesisPrompt — additive composition (T001)", () => {
  const COMPOSITION_HEADER =
    "=== ACTIVE REASONING ANGLES (additive capability composition) ===";

  it("flag OFF: a composite doc is ignored — byte-for-byte identical to no doc", () => {
    setFlag(false);
    expect(featureFlags.additiveCapabilityCompositionV1).toBe(false);

    const withoutDoc = selectAndBuildSynthesisPrompt(makeSynthInput());
    const withDoc = selectAndBuildSynthesisPrompt(
      makeSynthInput({ mergedCapabilityDocument: makeCompositeDoc() }),
    );

    expect(withDoc).toBe(withoutDoc);
    expect(withDoc).not.toContain(COMPOSITION_HEADER);
  });

  it("flag ON + composite: appends the directive to the unchanged primary prompt", () => {
    setFlag(true);
    expect(featureFlags.additiveCapabilityCompositionV1).toBe(true);

    const offBaseline = (() => {
      setFlag(false);
      const p = selectAndBuildSynthesisPrompt(makeSynthInput());
      setFlag(true);
      return p;
    })();

    const composed = selectAndBuildSynthesisPrompt(
      makeSynthInput({ mergedCapabilityDocument: makeCompositeDoc() }),
    );

    // Primary contract is preserved exactly as a prefix; the directive is
    // strictly additive (only downstream prepends exist, and the directive is
    // appended last).
    expect(composed.startsWith(offBaseline)).toBe(true);
    expect(composed.length).toBeGreaterThan(offBaseline.length);
    expect(composed).toContain(COMPOSITION_HEADER);
    // Restates the primary contract as authoritative.
    expect(composed).toContain("AUTHORITATIVE and NON-NEGOTIABLE");
    // Secondary angles are woven into the single primary shell.
    expect(composed).toContain("### Angle:");
  });

  it("flag ON + composite + high-severity tension: mandates disclosure", () => {
    setFlag(true);
    const doc = makeCompositeDoc({
      tensions: [makeTension("subjective_vs_empirical", "high")],
    });

    const composed = selectAndBuildSynthesisPrompt(
      makeSynthInput({ mergedCapabilityDocument: doc }),
    );

    expect(composed).toContain("MANDATORY TENSION DISCLOSURE");
  });

  it("flag ON + non-composite doc: no directive (gated on isComposite)", () => {
    setFlag(true);
    const offBaseline = (() => {
      setFlag(false);
      const p = selectAndBuildSynthesisPrompt(makeSynthInput());
      setFlag(true);
      return p;
    })();

    const result = selectAndBuildSynthesisPrompt(
      makeSynthInput({ mergedCapabilityDocument: makeNonCompositeDoc() }),
    );

    expect(result).toBe(offBaseline);
    expect(result).not.toContain(COMPOSITION_HEADER);
  });

  it("flag ON + no doc: no directive", () => {
    setFlag(true);
    const result = selectAndBuildSynthesisPrompt(makeSynthInput());
    expect(result).not.toContain(COMPOSITION_HEADER);
  });

  it("flag ON + composite: dispatch follows lockedRouteFamily, NOT the merged doc primary", () => {
    setFlag(true);
    const doc = makeCompositeDoc(); // activeSet.primary = personal_advisory_reflection

    // Lock to a DIFFERENT family than the doc's primary; the core prompt must
    // be the research builder, proving the merged doc never hijacks dispatch.
    const research = selectAndBuildSynthesisPrompt(
      makeSynthInput({
        lockedRouteFamily: "research_analysis_evidence",
        routeProfile: "research_analysis_evidence",
        mergedCapabilityDocument: doc,
      }),
    );
    const par = selectAndBuildSynthesisPrompt(
      makeSynthInput({ mergedCapabilityDocument: doc }),
    );

    // Different primary contracts ⇒ different core prompts before the directive.
    expect(research).not.toBe(par);
    // Both still receive the additive directive.
    expect(research).toContain(COMPOSITION_HEADER);
    expect(par).toContain(COMPOSITION_HEADER);
  });
});

// ── T003: silent high-severity tension omission detector ─────────────────────

describe("detectSilentlyOmittedHighSeverityTensions (T003)", () => {
  it("returns [] when there are no high-severity tensions", () => {
    const out = detectSilentlyOmittedHighSeverityTensions("any body text", {
      tensions: [
        makeTension("subjective_vs_empirical", "low"),
        makeTension("subjective_vs_empirical", "medium"),
      ],
    });
    expect(out).toEqual([]);
  });

  it("empty/whitespace body ⇒ every high-severity tension is omitted (fail-closed)", () => {
    const high = makeTension("subjective_vs_empirical", "high");
    expect(
      detectSilentlyOmittedHighSeverityTensions("", { tensions: [high] }),
    ).toEqual([high]);
    expect(
      detectSilentlyOmittedHighSeverityTensions("   \n  ", { tensions: [high] }),
    ).toEqual([high]);
  });

  it("disclosed tension (language + both sides present) ⇒ not flagged", () => {
    const high = makeTension("subjective_vs_empirical", "high");
    const body =
      "Your feelings here are valid; on the other hand, the research evidence points elsewhere, " +
      "so the answer balances both.";
    const out = detectSilentlyOmittedHighSeverityTensions(body, {
      tensions: [high],
    });
    expect(out).toEqual([]);
  });

  it("silently omitted tension (no disclosure language / missing a side) ⇒ flagged", () => {
    const high = makeTension("subjective_vs_empirical", "high");
    const body =
      "Here is some general guidance about the overall topic with no opposing framing.";
    const out = detectSilentlyOmittedHighSeverityTensions(body, {
      tensions: [high],
    });
    expect(out).toEqual([high]);
  });

  it("unknown axis ⇒ cannot confirm disclosure ⇒ flagged (fail-closed)", () => {
    const high = makeTension("made_up_unmapped_axis", "high");
    const body =
      "Your feelings matter; on the other hand, the research evidence and data say otherwise.";
    const out = detectSilentlyOmittedHighSeverityTensions(body, {
      tensions: [high],
    });
    expect(out).toEqual([high]);
  });
});

// ── T007: non-decision personal-advisory fallback consumes the doc ───────────

describe("buildNonDecisionPersonalAdvisoryBody — angle disclosure (T007)", () => {
  const SUBSTANTIVE_FRAGMENT =
    "Take a breath and notice what is actually within your control right now. " +
    "The weight you are carrying is real, and there is no single correct pace for working through it.";

  it("flag OFF: generic-path output identical with or without a composite doc", () => {
    setFlag(false);
    const withoutDoc = buildNonDecisionPersonalAdvisoryBody("feeling lost", null);
    const withDoc = buildNonDecisionPersonalAdvisoryBody(
      "feeling lost",
      null,
      makeCompositeDoc(),
    );
    expect(withDoc).toBe(withoutDoc);
    expect(withDoc).not.toContain("Angles considered:");
  });

  it("flag OFF: M-2 (substantive fragment) path identical with or without a composite doc", () => {
    setFlag(false);
    const withoutDoc = buildNonDecisionPersonalAdvisoryBody(
      "feeling lost",
      SUBSTANTIVE_FRAGMENT,
    );
    const withDoc = buildNonDecisionPersonalAdvisoryBody(
      "feeling lost",
      SUBSTANTIVE_FRAGMENT,
      makeCompositeDoc(),
    );
    expect(withDoc).toBe(withoutDoc);
    expect(withDoc).not.toContain("Angles considered:");
  });

  it("flag ON + composite (generic path): appends the angles disclosure", () => {
    setFlag(true);
    const baseline = buildNonDecisionPersonalAdvisoryBody("feeling lost", null);
    const composed = buildNonDecisionPersonalAdvisoryBody(
      "feeling lost",
      null,
      makeCompositeDoc(),
    );
    expect(composed.startsWith(baseline)).toBe(true);
    expect(composed).toContain("Angles considered:");
    expect(composed).toContain("decision ethics tradeoff angle");
    expect(composed).toContain("research analysis evidence angle");
  });

  it("flag ON + composite (M-2 path): appends the angles disclosure at the end", () => {
    setFlag(true);
    const baseline = buildNonDecisionPersonalAdvisoryBody(
      "feeling lost",
      SUBSTANTIVE_FRAGMENT,
    );
    const composed = buildNonDecisionPersonalAdvisoryBody(
      "feeling lost",
      SUBSTANTIVE_FRAGMENT,
      makeCompositeDoc(),
    );
    expect(composed.startsWith(baseline)).toBe(true);
    expect(composed).toContain("Angles considered:");
  });

  it("flag ON + non-composite doc: no disclosure (gated on isComposite)", () => {
    setFlag(true);
    const baseline = buildNonDecisionPersonalAdvisoryBody("feeling lost", null);
    const result = buildNonDecisionPersonalAdvisoryBody(
      "feeling lost",
      null,
      makeNonCompositeDoc(),
    );
    expect(result).toBe(baseline);
    expect(result).not.toContain("Angles considered:");
  });
});

// ── T005: four-layer composite deep-content certification coverage ───────────

describe("compositeDeepContentBlocksCertification (T005)", () => {
  function docWith(
    primary: RouteFamilyId,
    secondaryFamilies: RouteFamilyId[],
    isComposite: boolean,
  ): Pick<MergedCapabilityDocument, "activeSet" | "capabilities"> {
    return {
      activeSet: {
        primary,
        activeRouteFamilies: [primary, ...secondaryFamilies],
        activePhaseFamilies: [],
        isComposite,
      },
      capabilities: [
        { routeFamily: primary, isPrimary: true, phaseFamilies: [], phaseOutputs: [] },
        ...secondaryFamilies.map(rf => ({
          routeFamily: rf,
          isPrimary: false,
          phaseFamilies: [],
          phaseOutputs: [],
        })),
      ],
    };
  }

  it("non-composite ⇒ never blocks (false)", () => {
    expect(
      compositeDeepContentBlocksCertification(
        docWith("research_analysis_evidence", ["decision_ethics_tradeoff"], false),
      ),
    ).toBe(false);
  });

  it("composite, PRIMARY is deep ⇒ false (primary already requires deep coverage)", () => {
    // personal_advisory_reflection is a deep family; the contract already
    // requires deep-layer coverage for it, so no extra block is needed.
    expect(
      compositeDeepContentBlocksCertification(
        docWith("personal_advisory_reflection", ["decision_ethics_tradeoff"], true),
      ),
    ).toBe(false);
  });

  it("composite, primary NOT deep, a SECONDARY is deep ⇒ true (uncovered deep content)", () => {
    expect(
      compositeDeepContentBlocksCertification(
        docWith("research_analysis_evidence", ["decision_ethics_tradeoff"], true),
      ),
    ).toBe(true);
  });

  it("composite, primary NOT deep, NO deep secondary ⇒ false", () => {
    expect(
      compositeDeepContentBlocksCertification(
        docWith("research_analysis_evidence", ["symbolic_creative_platform"], true),
      ),
    ).toBe(false);
  });
});

// ── T006: grounded_certified composite promotion block ───────────────────────

describe("compositeSessionBlocksGroundedPromotion (T006)", () => {
  it("null doc (non-composite session) ⇒ false (promotes exactly as today)", () => {
    expect(compositeSessionBlocksGroundedPromotion(null)).toBe(false);
  });

  it("non-composite doc ⇒ false", () => {
    expect(compositeSessionBlocksGroundedPromotion(makeNonCompositeDoc())).toBe(false);
  });

  it("composite doc ⇒ true (blocks over-promotion of ungrounded secondary sections)", () => {
    expect(compositeSessionBlocksGroundedPromotion(makeCompositeDoc())).toBe(true);
  });
});
