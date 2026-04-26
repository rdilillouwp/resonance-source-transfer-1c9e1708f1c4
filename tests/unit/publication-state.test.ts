import { describe, it, expect } from "vitest";
import {
  classifyTone,
  derivePublicationState,
  derivePublicationStateView,
  type PublicationStateInput,
  type PublicationStateView,
} from "@/lib/publication-state";

/**
 * Task #1082 — Publication-state UI helper tests.
 *
 * Pure presentation logic. These tests do NOT exercise the publication
 * gate, certification rules, server routes, or schema. They only verify
 * the read-only mapper that produces the result-page badge, caption, and
 * "Why this is advisory" expander content.
 *
 * Per the task spec we cover:
 *   (a) certified state → certified badge label
 *   (b) advisory state → advisory badge + reason content
 *   (c) state-mismatch guard — badge label always matches the underlying
 *       publication-state field
 *   (d) tone classifier — relational prompts get a different tone-mode
 *       than technical ones
 */

describe("derivePublicationState — four-state derivation", () => {
  it("delivered_certified → certified", () => {
    const input: PublicationStateInput = {
      publicOutcome: { kind: "delivered_certified", advisoryCauses: [] },
    };
    expect(derivePublicationState(input)).toBe("certified");
  });

  it("delivered_advisory → advisory", () => {
    const input: PublicationStateInput = {
      publicOutcome: {
        kind: "delivered_advisory",
        advisoryCauses: ["partial_certification"],
      },
    };
    expect(derivePublicationState(input)).toBe("advisory");
  });

  it("withheld_refused with no hard-failure flag → withheld", () => {
    const input: PublicationStateInput = {
      publicOutcome: {
        kind: "withheld_refused",
        refusalReasonCode: "WITHHELD_INTEGRITY_GATE",
      },
      isHardWithheld: false,
    };
    expect(derivePublicationState(input)).toBe("withheld");
  });

  it("withheld_refused + isHardWithheld=true → failed", () => {
    const input: PublicationStateInput = {
      publicOutcome: { kind: "withheld_refused" },
      isHardWithheld: true,
    };
    expect(derivePublicationState(input)).toBe("failed");
  });

  it("withheld_refused + terminalClass starts with FAILED_ → failed", () => {
    const input: PublicationStateInput = {
      publicOutcome: { kind: "withheld_refused" },
      terminalClass: "FAILED_INTEGRITY_GATE",
    };
    expect(derivePublicationState(input)).toBe("failed");
  });

  it("withheld_refused + status=hardlocked → failed", () => {
    const input: PublicationStateInput = {
      publicOutcome: { kind: "withheld_refused" },
      status: "hardlocked",
    };
    expect(derivePublicationState(input)).toBe("failed");
  });

  it("falls back to publicationState when publicOutcome is absent", () => {
    expect(
      derivePublicationState({ publicationState: "certified" }),
    ).toBe("certified");
    expect(
      derivePublicationState({ publicationState: "advisory" }),
    ).toBe("advisory");
    expect(
      derivePublicationState({
        publicationState: "withheld",
        isHardWithheld: false,
      }),
    ).toBe("withheld");
    expect(
      derivePublicationState({ publicationState: "failed" }),
    ).toBe("failed");
  });

  it("treats a withheld publicationState with hard-failure flags as failed", () => {
    expect(
      derivePublicationState({
        publicationState: "withheld",
        isHardWithheld: true,
      }),
    ).toBe("failed");
    expect(
      derivePublicationState({
        publicationState: "withheld",
        terminalClass: "FAILED_PHASE_GATE",
      }),
    ).toBe("failed");
  });

  it("defaults to advisory for an empty input (safe fallback)", () => {
    expect(derivePublicationState({})).toBe("advisory");
  });
});

describe("derivePublicationStateView — banner data builder", () => {
  it("certified state has no advisoryReason and a positive caption", () => {
    const view = derivePublicationStateView({
      publicOutcome: { kind: "delivered_certified" },
    });
    expect(view.state).toBe("certified");
    expect(view.advisoryReason).toBeNull();
    expect(view.label).toMatch(/Certified/i);
    expect(view.caption.length).toBeGreaterThan(20);
  });

  it("advisory state surfaces the canonical TerminalOutcome reason code lines", () => {
    const view = derivePublicationStateView({
      publicOutcome: {
        kind: "delivered_advisory",
        advisoryCauses: ["partial_certification"],
      },
      publicationReasonCode: "ADVISORY_AMBIGUITY_ROUTED",
    });
    expect(view.state).toBe("advisory");
    expect(view.advisoryReason).not.toBeNull();
    expect(view.advisoryReason!.resolvedCode).toBe("ADVISORY_AMBIGUITY_ROUTED");
    expect(view.advisoryReason!.whatWasMissing).toMatch(/more than one|reasonable/i);
    expect(view.advisoryReason!.whatWouldCertify).toMatch(/context|inputs|clarification/i);
    expect(view.advisoryReason!.whatYouCanStillUse).toMatch(/framework|tradeoffs|reasoning/i);
  });

  it("falls back to publicOutcome.advisoryCauses when publicationReasonCode is absent", () => {
    const view = derivePublicationStateView({
      publicOutcome: {
        kind: "delivered_advisory",
        advisoryCauses: ["secondary_layer_incomplete"],
      },
    });
    expect(view.state).toBe("advisory");
    expect(view.advisoryReason!.resolvedCode).toBe("secondary_layer_incomplete");
    expect(view.advisoryReason!.whatWasMissing).toMatch(/secondary review/i);
  });

  it("uses a generic blurb for unknown advisory codes", () => {
    const view = derivePublicationStateView({
      publicOutcome: {
        kind: "delivered_advisory",
        advisoryCauses: ["totally_unknown_code"],
      },
      publicationReasonCode: "ALSO_UNKNOWN_CODE",
    });
    expect(view.state).toBe("advisory");
    expect(view.advisoryReason!.resolvedCode).toBe("ADVISORY_GENERIC");
    expect(view.advisoryReason!.whatWasMissing.length).toBeGreaterThan(20);
  });

  it("withheld state surfaces a withheld-specific blurb", () => {
    const view = derivePublicationStateView({
      publicOutcome: {
        kind: "withheld_refused",
        refusalReasonCode: "WITHHELD_INTEGRITY_GATE",
      },
      isHardWithheld: false,
    });
    expect(view.state).toBe("withheld");
    expect(view.advisoryReason!.resolvedCode).toBe("WITHHELD_INTEGRITY_GATE");
    expect(view.label).toMatch(/Withheld/i);
  });

  it("failed state surfaces the failed-specific copy and a generic reason fallback", () => {
    const view = derivePublicationStateView({
      publicOutcome: { kind: "withheld_refused" },
      isHardWithheld: true,
    });
    expect(view.state).toBe("failed");
    expect(view.label).toMatch(/Failed/i);
    expect(view.advisoryReason!.resolvedCode).toBe("FAILED_GENERIC");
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
        publicOutcome: { kind: "delivered_advisory" },
        publicationReasonCode: code,
      });
      expect(view.advisoryReason).not.toBeNull();
      expect(view.advisoryReason!.resolvedCode).toBe(code);
      // Non-generic fallback means we found the code-specific blurb.
      expect(view.advisoryReason!.resolvedCode).not.toBe("ADVISORY_GENERIC");
    }
  });

  it("rejects ADVISORY_* codes on a withheld banner and falls back to WITHHELD_GENERIC", () => {
    // Cross-family mismatch guard: a corrupted /view payload that pairs a
    // withheld state with an ADVISORY_* reason code must NOT show the
    // advisory rationale. The user must always see copy that matches the
    // banner's actual state.
    const view = derivePublicationStateView({
      publicOutcome: { kind: "withheld_refused" },
      publicationReasonCode: "ADVISORY_AMBIGUITY_ROUTED",
      isHardWithheld: false,
    });
    expect(view.state).toBe("withheld");
    expect(view.advisoryReason!.resolvedCode).toBe("WITHHELD_GENERIC");
  });

  it("rejects ADVISORY_* codes on a failed banner and falls back to FAILED_GENERIC", () => {
    const view = derivePublicationStateView({
      publicOutcome: { kind: "withheld_refused" },
      publicationReasonCode: "ADVISORY_VALIDATOR_DOWNGRADED",
      isHardWithheld: true,
    });
    expect(view.state).toBe("failed");
    expect(view.advisoryReason!.resolvedCode).toBe("FAILED_GENERIC");
  });

  it("rejects WITHHELD_* codes on an advisory banner and falls back to ADVISORY_GENERIC", () => {
    const view = derivePublicationStateView({
      publicOutcome: { kind: "delivered_advisory" },
      publicationReasonCode: "WITHHELD_INTEGRITY_GATE",
    });
    expect(view.state).toBe("advisory");
    expect(view.advisoryReason!.resolvedCode).toBe("ADVISORY_GENERIC");
  });

  it("WITHHELD_HARDLOCK is treated as a failed-family code (matches a failed banner only)", () => {
    // WITHHELD_HARDLOCK is the hard-stop withheld variant; semantically it
    // belongs with `failed`, not the soft `withheld` policy refusal.
    const failedView = derivePublicationStateView({
      publicOutcome: { kind: "withheld_refused" },
      publicationReasonCode: "WITHHELD_HARDLOCK",
      isHardWithheld: true,
    });
    expect(failedView.state).toBe("failed");
    expect(failedView.advisoryReason!.resolvedCode).toBe("WITHHELD_HARDLOCK");

    const withheldView = derivePublicationStateView({
      publicOutcome: { kind: "withheld_refused" },
      publicationReasonCode: "WITHHELD_HARDLOCK",
      isHardWithheld: false,
    });
    expect(withheldView.state).toBe("withheld");
    expect(withheldView.advisoryReason!.resolvedCode).toBe("WITHHELD_GENERIC");
  });

  it("every known PublicOutcome AdvisoryCauseCode resolves to a non-generic content card", () => {
    const causes = [
      "partial_certification",
      "snapshot_recovery_used",
      "secondary_layer_incomplete",
      "confidence_softened",
    ];
    for (const cause of causes) {
      const view = derivePublicationStateView({
        publicOutcome: {
          kind: "delivered_advisory",
          advisoryCauses: [cause],
        },
      });
      expect(view.advisoryReason!.resolvedCode).toBe(cause);
    }
  });
});

describe("classifyTone — prompt → tone mode", () => {
  it("returns analytic for empty / business prompts", () => {
    expect(classifyTone({})).toBe("analytic");
    expect(classifyTone({ userInput: "" })).toBe("analytic");
    expect(
      classifyTone({
        userInput: "What architecture direction should I choose for a new product?",
      }),
    ).toBe("analytic");
    expect(
      classifyTone({
        userInput: "Should we adopt this new framework over the next 18 months?",
      }),
    ).toBe("analytic");
  });

  it("returns reflective for relational / personal prompts", () => {
    const cases = [
      "Should I continue my current relationship?",
      "I hate my job — should I leave?",
      "I feel burned out, what should I do?",
      "My marriage is struggling and I'm not sure what to do",
      "I feel stuck and lost",
      "Should I quit my job if I'm unhappy but don't have savings?",
    ];
    for (const prompt of cases) {
      expect(classifyTone({ userInput: prompt })).toBe("reflective");
    }
  });

  it("returns supportive for safety / crisis prompts", () => {
    const cases = [
      "I want to harm myself, what should I do?",
      "I'm having a panic attack, please help",
      "There's a crisis at home and I don't know what to do",
    ];
    for (const prompt of cases) {
      expect(classifyTone({ userInput: prompt })).toBe("supportive");
    }
  });

  it("safety route_profile triggers supportive when no keyword matches", () => {
    expect(
      classifyTone({ routeProfile: "safety", userInput: "what should I do next" }),
    ).toBe("supportive");
  });

  it("safety route_profile wins over empty/null userInput (precedence regression)", () => {
    // Continuation runs and other view payloads where userInput is missing
    // must still respect the routing engine's safety classification — the
    // route signal is the strongest, server-side classifier we have.
    expect(classifyTone({ routeProfile: "safety" })).toBe("supportive");
    expect(classifyTone({ routeProfile: "safety", userInput: "" })).toBe("supportive");
    expect(classifyTone({ routeProfile: "safety", userInput: null })).toBe("supportive");
  });

  it("snapshot diff: relational prompt and technical prompt produce different modes", () => {
    const technical = classifyTone({
      userInput: "What architecture direction should I choose for a new product?",
    });
    const relational = classifyTone({
      userInput: "Should I continue my current relationship?",
    });
    expect(technical).not.toBe(relational);
  });
});
