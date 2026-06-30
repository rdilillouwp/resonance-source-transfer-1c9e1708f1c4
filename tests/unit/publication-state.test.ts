import { describe, it, expect } from "vitest";
import {
  classifyTone,
  derivePublicationState,
  derivePublicationStateView,
  type PublicationStateView,
} from "@/lib/publication-state";

/**
 * Task #1082 / Task #1736 — Publication-state UI helper tests.
 *
 * Pure presentation logic. These tests do NOT exercise the publication
 * gate, certification rules, server routes, or schema. They verify
 * the read-only mapper that produces the result-page badge, summary
 * header, strength bars, and (advisory-only) expandable detail content.
 *
 * Task #1736 updated the view model:
 *   - Labels are now utility-first ("Strongly Supported", "Decision
 *     Support", etc.) — they do NOT embed the technical state name.
 *   - `caption` is now `summaryMicrocopy`.
 *   - advisory reason uses `whatsGrounded` / `unknownItems` /
 *     `unknowableItems` / `whatWouldStrengthen` / `howToUseThis`
 *     instead of the old whatWasMissing / whatWouldCertify /
 *     whatYouCanStillUse shape.
 *   - `view.state` is ALWAYS the canonical technical state — callers
 *     who need to branch on state read `view.state`, not `view.label`.
 */

describe("derivePublicationState — direct read of publicationState", () => {
  it("maps each canonical state value to the matching view", () => {
    expect(derivePublicationState({ publicationState: "certified" })).toBe("certified");
    expect(derivePublicationState({ publicationState: "advisory" })).toBe("advisory");
    expect(derivePublicationState({ publicationState: "withheld" })).toBe("withheld");
    expect(derivePublicationState({ publicationState: "failed" })).toBe("failed");
  });

  it("maps grounded_certified (a certified subtype) to the certified view, not advisory", () => {
    expect(derivePublicationState({ publicationState: "grounded_certified" })).toBe("certified");
    expect(derivePublicationState({ publicationState: "GROUNDED_CERTIFIED" })).toBe("certified");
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
  it("certified state has no advisoryReason, no strengthBars, and a non-empty summaryMicrocopy", () => {
    const view = derivePublicationStateView({ publicationState: "certified" });
    expect(view.state).toBe("certified");
    expect(view.advisoryReason).toBeNull();
    expect(view.strengthBars).toBeNull();
    // Task #1736: label is utility-first — does not embed the technical state name.
    expect(view.label).toBe("Strongly Supported");
    expect(view.summaryMicrocopy.length).toBeGreaterThan(20);
    expect(view.resultSummaryHeader.length).toBeGreaterThan(20);
  });

  it("advisory state surfaces the canonical TerminalOutcome reason code lines", () => {
    const view = derivePublicationStateView({
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_AMBIGUITY_ROUTED",
    });
    expect(view.state).toBe("advisory");
    expect(view.advisoryReason).not.toBeNull();
    expect(view.advisoryReason!.resolvedCode).toBe("ADVISORY_AMBIGUITY_ROUTED");
    // New field names (Task #1736)
    expect(view.advisoryReason!.whatsGrounded.length).toBeGreaterThan(20);
    expect(view.advisoryReason!.unknownItems).toMatch(/context|factors|constraints|priorities/i);
    expect(view.advisoryReason!.unknowableItems).toMatch(/evolve|decision|change/i);
    expect(view.advisoryReason!.whatWouldStrengthen).toMatch(/context|inputs|clarification|missing/i);
    expect(view.advisoryReason!.howToUseThis).toMatch(/framework|tradeoffs|reasoning|assumptions/i);
  });

  it("advisory state with unknown reason code falls back to a generic blurb", () => {
    const view = derivePublicationStateView({
      publicationState: "advisory",
      publicationReasonCode: "TOTALLY_UNKNOWN_CODE",
    });
    expect(view.state).toBe("advisory");
    expect(view.advisoryReason!.resolvedCode).toBe("ADVISORY_GENERIC");
    expect(view.advisoryReason!.whatsGrounded.length).toBeGreaterThan(20);
  });

  it("withheld state surfaces badge + summaryMicrocopy only — NO advisoryReason expander", () => {
    const view = derivePublicationStateView({
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_INTEGRITY_GATE",
    });
    expect(view.state).toBe("withheld");
    // Task #1736: withheld label is "More Information Needed" (soft)
    // or "Insufficient Basis" (serious). WITHHELD_INTEGRITY_GATE is not
    // in the soft set, so it resolves to "Insufficient Basis".
    expect(view.label).toBe("Insufficient Basis");
    expect(view.advisoryReason).toBeNull();
    expect(view.summaryMicrocopy.length).toBeGreaterThan(10);
  });

  it("withheld soft codes resolve to 'More Information Needed'", () => {
    const softCodes = [
      "WITHHELD_CLARIFICATION_REQUEST",
      "WITHHELD_EMPTY_OR_INVALID",
      "WITHHELD_MISSING_CORE_OUTPUT",
    ];
    for (const code of softCodes) {
      const view = derivePublicationStateView({ publicationState: "withheld", publicationReasonCode: code });
      expect(view.label).toBe("More Information Needed");
      expect(view.withheldVariant).toBe("soft");
    }
  });

  it("withheld serious (unknown) codes resolve to 'Insufficient Basis'", () => {
    const seriousCodes = [
      "WITHHELD_SAFETY_REFUSAL",
      "WITHHELD_DECISION_ENFORCEMENT",
      "WITHHELD_CROSS_PHASE_CONTRADICTION",
      null,
      undefined,
    ];
    for (const code of seriousCodes) {
      const view = derivePublicationStateView({ publicationState: "withheld", publicationReasonCode: code });
      expect(view.label).toBe("Insufficient Basis");
      expect(view.withheldVariant).toBe("serious");
    }
  });

  it("failed state surfaces badge + summaryMicrocopy only — NO advisoryReason expander", () => {
    const view = derivePublicationStateView({
      publicationState: "failed",
      publicationReasonCode: "RUNTIME_FAILURE",
    });
    expect(view.state).toBe("failed");
    expect(view.advisoryReason).toBeNull();
    expect(view.summaryMicrocopy.length).toBeGreaterThan(10);
  });

  it("strength bars are derived from scores for advisory only", () => {
    const withScores = derivePublicationStateView({
      publicationState: "advisory",
      integrityScore: 80,
    });
    expect(withScores.strengthBars).not.toBeNull();
    expect(withScores.strengthBars!.realWorldPredictability).toBe("High");

    const certified = derivePublicationStateView({
      publicationState: "certified",
      integrityScore: 80,
    });
    expect(certified.strengthBars).toBeNull();

    const noScores = derivePublicationStateView({ publicationState: "advisory" });
    expect(noScores.strengthBars).toBeNull();
  });

  it("strength bar thresholds: ≥70=High, 40-69=Moderate, <40=Limited", () => {
    const h = derivePublicationStateView({ publicationState: "advisory", integrityScore: 70 });
    expect(h.strengthBars!.realWorldPredictability).toBe("High");

    const m = derivePublicationStateView({ publicationState: "advisory", integrityScore: 40 });
    expect(m.strengthBars!.realWorldPredictability).toBe("Moderate");

    const l = derivePublicationStateView({ publicationState: "advisory", integrityScore: 39 });
    expect(l.strengthBars!.realWorldPredictability).toBe("Limited");
  });

  it("recommendedNextStep is non-null for certified, advisory, withheld-soft; null for withheld-serious and failed", () => {
    expect(derivePublicationStateView({ publicationState: "certified" }).recommendedNextStep).not.toBeNull();
    expect(derivePublicationStateView({ publicationState: "advisory" }).recommendedNextStep).not.toBeNull();
    expect(derivePublicationStateView({ publicationState: "withheld", publicationReasonCode: "WITHHELD_CLARIFICATION_REQUEST" }).recommendedNextStep).not.toBeNull();
    expect(derivePublicationStateView({ publicationState: "withheld", publicationReasonCode: "WITHHELD_SAFETY_REFUSAL" }).recommendedNextStep).toBeNull();
    expect(derivePublicationStateView({ publicationState: "failed" }).recommendedNextStep).toBeNull();
  });
});

describe("view.state always equals the canonical state (label carries utility copy, not state name)", () => {
  // Task #1736: labels are utility-first ("Strongly Supported", "Decision
  // Support", etc.) — they intentionally do NOT embed the technical state
  // name. `view.state` is the single source of truth for conditional logic.
  const cases: Array<{ state: PublicationStateView; expectedLabel: RegExp }> = [
    { state: "certified", expectedLabel: /strongly supported/i },
    { state: "advisory", expectedLabel: /decision support/i },
    // withheld defaults to serious (unknown code) → "Insufficient Basis"
    { state: "withheld", expectedLabel: /insufficient basis/i },
    { state: "failed", expectedLabel: /run incomplete/i },
  ];

  for (const { state, expectedLabel } of cases) {
    it(`state="${state}" → view.state="${state}" and label matches ${expectedLabel}`, () => {
      const view = derivePublicationStateView({ publicationState: state });
      expect(view.state).toBe(state);
      expect(view.label).toMatch(expectedLabel);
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
      expect(view.advisoryReason!.resolvedCode).not.toBe("ADVISORY_GENERIC");
    }
  });

  it("non-advisory states never expose the expander even when a code is set", () => {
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
    const onlyAllowedField: Parameters<typeof classifyTone>[0] = {
      routeProfile: "Standard Analysis",
    };
    expect(classifyTone(onlyAllowedField)).toBe("analytic");
  });
});
