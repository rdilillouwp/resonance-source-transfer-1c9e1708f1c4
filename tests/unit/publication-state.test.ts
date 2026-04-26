import { describe, it, expect } from "vitest";
import {
  classifyTone,
  derivePublicationState,
  derivePublicationStateView,
  type PublicationStateView,
} from "@/lib/publication-state";

/**
 * Task #1082 — Publication-state UI helper tests.
 *
 * Pure presentation logic. These tests do NOT exercise the publication
 * gate, certification rules, server routes, or schema. They only verify
 * the read-only mapper that produces the result-page badge, caption, and
 * (advisory-only) "Why this is advisory" expander content.
 *
 * Per spec the helper:
 *   - reads `publicationState` directly (no client-side re-derivation)
 *   - shows the expander ONLY when state === "advisory"
 *   - resolves the three-line content from `publicationReasonCode`
 *   - classifies tone from existing /view payload fields only
 */

describe("derivePublicationState — direct read of publicationState", () => {
  it("maps each canonical state value to the matching view", () => {
    expect(derivePublicationState({ publicationState: "certified" })).toBe("certified");
    expect(derivePublicationState({ publicationState: "advisory" })).toBe("advisory");
    expect(derivePublicationState({ publicationState: "withheld" })).toBe("withheld");
    expect(derivePublicationState({ publicationState: "failed" })).toBe("failed");
  });

  it("normalizes case differences", () => {
    expect(derivePublicationState({ publicationState: "CERTIFIED" })).toBe("certified");
    expect(derivePublicationState({ publicationState: "Withheld" })).toBe("withheld");
  });

  it("falls back to advisory (the safer caption) for unknown / empty / null values", () => {
    expect(derivePublicationState({})).toBe("advisory");
    expect(derivePublicationState({ publicationState: null })).toBe("advisory");
    expect(derivePublicationState({ publicationState: "" })).toBe("advisory");
    expect(derivePublicationState({ publicationState: "something-weird" })).toBe("advisory");
  });
});

describe("derivePublicationStateView — banner data builder", () => {
  it("certified state has no advisoryReason and a positive caption", () => {
    const view = derivePublicationStateView({ publicationState: "certified" });
    expect(view.state).toBe("certified");
    expect(view.advisoryReason).toBeNull();
    expect(view.label).toMatch(/Certified/i);
    expect(view.caption.length).toBeGreaterThan(20);
  });

  it("advisory state surfaces the canonical TerminalOutcome reason code lines", () => {
    const view = derivePublicationStateView({
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_AMBIGUITY_ROUTED",
    });
    expect(view.state).toBe("advisory");
    expect(view.advisoryReason).not.toBeNull();
    expect(view.advisoryReason!.resolvedCode).toBe("ADVISORY_AMBIGUITY_ROUTED");
    expect(view.advisoryReason!.whatWasMissing).toMatch(/more than one|reasonable/i);
    expect(view.advisoryReason!.whatWouldCertify).toMatch(/context|inputs|clarification/i);
    expect(view.advisoryReason!.whatYouCanStillUse).toMatch(/framework|tradeoffs|reasoning/i);
  });

  it("advisory state with unknown reason code falls back to a generic blurb", () => {
    const view = derivePublicationStateView({
      publicationState: "advisory",
      publicationReasonCode: "TOTALLY_UNKNOWN_CODE",
    });
    expect(view.state).toBe("advisory");
    expect(view.advisoryReason!.resolvedCode).toBe("ADVISORY_GENERIC");
    expect(view.advisoryReason!.whatWasMissing.length).toBeGreaterThan(20);
  });

  it("withheld state surfaces badge + caption only — NO expander (spec step 2)", () => {
    const view = derivePublicationStateView({
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_INTEGRITY_GATE",
    });
    expect(view.state).toBe("withheld");
    expect(view.label).toMatch(/Withheld/i);
    expect(view.advisoryReason).toBeNull();
  });

  it("failed state surfaces badge + caption only — NO expander (spec step 2)", () => {
    const view = derivePublicationStateView({
      publicationState: "failed",
      publicationReasonCode: "RUNTIME_FAILURE",
    });
    expect(view.state).toBe("failed");
    expect(view.label).toMatch(/Failed/i);
    expect(view.advisoryReason).toBeNull();
  });
});

describe("badge-label state-mismatch guard", () => {
  // For every supported state, the label MUST contain a substring that
  // unambiguously identifies the underlying state. This is the cheap
  // cross-check that the badge can never lie about what it represents.
  const cases: Array<{ state: PublicationStateView; mustContain: RegExp }> = [
    { state: "certified", mustContain: /certified/i },
    { state: "advisory", mustContain: /advisory/i },
    { state: "withheld", mustContain: /withheld/i },
    { state: "failed", mustContain: /failed/i },
  ];

  for (const { state, mustContain } of cases) {
    it(`label for ${state} contains "${mustContain}"`, () => {
      const view = derivePublicationStateView({ publicationState: state });
      expect(view.state).toBe(state);
      expect(view.label).toMatch(mustContain);
    });
  }

  it("every known TerminalOutcome advisory reason code resolves to a non-generic content card", () => {
    const advisoryCodes = [
      "ADVISORY_AMBIGUITY_ROUTED",
      "ADVISORY_VALIDATOR_DOWNGRADED",
      "ADVISORY_CLARIFICATION_REQUEST",
      "ADVISORY_PARTIAL_GROUNDING",
      "ADVISORY_TRUST_DEGRADED",
      "ADVISORY_R6_FIELD_PROJECTION_GAP",
      "ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED",
    ];
    for (const code of advisoryCodes) {
      const view = derivePublicationStateView({
        publicationState: "advisory",
        publicationReasonCode: code,
      });
      expect(view.advisoryReason).not.toBeNull();
      expect(view.advisoryReason!.resolvedCode).toBe(code);
      // Non-generic fallback means we found the code-specific blurb.
      expect(view.advisoryReason!.resolvedCode).not.toBe("ADVISORY_GENERIC");
    }
  });

  it("non-advisory states never expose the expander even when a code is set", () => {
    // Defense-in-depth: even if a withheld/failed payload happens to carry
    // an ADVISORY_* reason code, the helper must not surface advisory
    // rationale under the wrong banner.
    const withheld = derivePublicationStateView({
      publicationState: "withheld",
      publicationReasonCode: "ADVISORY_AMBIGUITY_ROUTED",
    });
    expect(withheld.advisoryReason).toBeNull();

    const failed = derivePublicationStateView({
      publicationState: "failed",
      publicationReasonCode: "ADVISORY_VALIDATOR_DOWNGRADED",
    });
    expect(failed.advisoryReason).toBeNull();

    const certified = derivePublicationStateView({
      publicationState: "certified",
      publicationReasonCode: "ADVISORY_PARTIAL_GROUNDING",
    });
    expect(certified.advisoryReason).toBeNull();
  });
});

describe("classifyTone — uses only existing prompt-classification fields", () => {
  it("returns analytic by default for unknown / empty / standard route profiles", () => {
    expect(classifyTone({})).toBe("analytic");
    expect(classifyTone({ routeProfile: null })).toBe("analytic");
    expect(classifyTone({ routeProfile: "" })).toBe("analytic");
    expect(classifyTone({ routeProfile: "Standard Analysis" })).toBe("analytic");
    expect(classifyTone({ routeProfile: "Deep" })).toBe("analytic");
    expect(classifyTone({ routeProfile: "Quick" })).toBe("analytic");
  });

  it("returns supportive when routeProfile is 'safety' (route is the named classification field)", () => {
    expect(classifyTone({ routeProfile: "safety" })).toBe("supportive");
    expect(classifyTone({ routeProfile: "Safety" })).toBe("supportive");
    expect(classifyTone({ routeProfile: "safety_v2" })).toBe("supportive");
  });

  it("snapshot diff: a safety session and a technical session produce different modes", () => {
    const technical = classifyTone({ routeProfile: "Standard Analysis" });
    const safety = classifyTone({ routeProfile: "safety" });
    expect(technical).toBe("analytic");
    expect(safety).toBe("supportive");
    expect(technical).not.toBe(safety);
  });

  it("ToneInput type only consumes prompt-classification fields (no prompt text, no outcome codes)", () => {
    // Regression: earlier drafts used a keyword classifier over `userInput`,
    // and a later draft tried to consult `publicationReasonCode` as a
    // secondary signal. The task spec restricts detection to existing
    // prompt-classification fields (route_family, route_profile,
    // archetype_prediction). The TypeScript signature of `ToneInput` is
    // the enforcement point — this test documents the contract by passing
    // the only allowed field and asserting the default safe behavior for
    // unknown values. Adding `userInput` or `publicationReasonCode` here
    // would not compile.
    const onlyAllowedField: Parameters<typeof classifyTone>[0] = {
      routeProfile: "Standard Analysis",
    };
    expect(classifyTone(onlyAllowedField)).toBe("analytic");
  });
});
