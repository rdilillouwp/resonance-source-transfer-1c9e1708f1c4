// Task #992 — unit tests for the canonical public-outcome resolver.
//
// Covers:
//   - certified pass-through
//   - advisory with snapshot recovery (provenance line)
//   - advisory without recovery (no provenance line)
//   - hard withhold with specific reason code
//   - hard withhold without reason code (falls back to generic line)
//   - every WITHHOLD_REASON_USER_LINES key resolves to that line
//   - non-negotiable rule: substantive answer ⇒ kind ≠ withheld_refused
//   - resolver precedence: kind never flips after step selection

import { describe, it, expect, vi } from "vitest";
import {
  resolvePublicOutcome,
  publicOutcomeToExportBlock,
  ADVISORY_CAUSE_CODES,
  type ResolvePublicOutcomeInput,
} from "@shared/public-outcome";
import {
  WITHHOLD_REASON_USER_LINES,
  PUBLICATION_TRUST_COPY,
} from "@shared/publication-contract";
import type { TerminalAssessment } from "@shared/delivery-tier";

const SUBSTANTIVE_BODY = [
  "Recommendation: proceed with the smaller pilot in Q3, contingent on legal sign-off.",
  "The dominant constraint is the regulatory deadline; tradeoffs against ramp speed are explained below.",
  "If the pilot exceeds 200 users in week one, escalate to the steering committee within 48 hours.",
].join("\n");

const ASSESSMENT_CERTIFIED: TerminalAssessment = {
  usable_answer_exists: true,
  certification_passed: true,
  answer_critical_failures: [],
  non_answer_critical_failures: [],
  blocking_failures: [],
  delivery_tier: "certified",
};

const ASSESSMENT_PROVISIONAL: TerminalAssessment = {
  usable_answer_exists: true,
  certification_passed: false,
  answer_critical_failures: [],
  non_answer_critical_failures: ["certification_path_incomplete:provisional_baseline_used"],
  blocking_failures: ["certification_path_incomplete:provisional_baseline_used"],
  delivery_tier: "advisory",
};

const ASSESSMENT_FAILED: TerminalAssessment = {
  usable_answer_exists: false,
  certification_passed: false,
  answer_critical_failures: ["FAILED_PHASE_GATE"],
  non_answer_critical_failures: [],
  blocking_failures: ["FAILED_PHASE_GATE"],
  delivery_tier: "withheld",
};

describe("resolvePublicOutcome — happy paths", () => {
  it("certified + delivered + no causes → delivered_certified", () => {
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_CERTIFIED,
      publicationState: "certified",
      finalAnswerBody: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "canonical_synthesized_output",
    });
    expect(out.kind).toBe("delivered_certified");
    expect(out.title).toBe(PUBLICATION_TRUST_COPY.certified.badge);
    expect(out.summary).toBe(PUBLICATION_TRUST_COPY.certified.line);
    expect(out.advisoryCauses).toEqual([]);
    expect(out.provenanceNote).toBeUndefined();
  });

  it("provisional with snapshot recovery used → advisory + provenance line", () => {
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_PROVISIONAL,
      publicationState: "advisory",
      finalAnswerBody: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "synthesized_output",
      bestDecisionPayloadUsed: true,
      finalAnswerWouldBeAbsentWithoutPayload: true,
    });
    expect(out.kind).toBe("delivered_advisory");
    expect(out.advisoryCauses).toContain("partial_certification");
    expect(out.advisoryCauses).toContain("snapshot_recovery_used");
    expect(out.provenanceNote).toBeDefined();
    expect(out.provenanceNote!.toLowerCase()).toContain("preserved");
  });

  it("provisional without snapshot recovery → advisory, no provenance line", () => {
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_PROVISIONAL,
      publicationState: "advisory",
      finalAnswerBody: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "synthesized_output",
      bestDecisionPayloadUsed: false,
    });
    expect(out.kind).toBe("delivered_advisory");
    expect(out.provenanceNote).toBeUndefined();
  });

  it("snapshot inspected but answer would survive without it → no provenance line", () => {
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_PROVISIONAL,
      publicationState: "advisory",
      finalAnswerBody: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "validated_public_decision_output",
      bestDecisionPayloadUsed: true,
      finalAnswerWouldBeAbsentWithoutPayload: false,
    });
    expect(out.kind).toBe("delivered_advisory");
    expect(out.advisoryCauses).not.toContain("snapshot_recovery_used");
    expect(out.provenanceNote).toBeUndefined();
  });

  // Task #1016 — when persisted publicationState='advisory' is the canonical
  // truth, secondary-layer causes show up in the advisory cause list.
  it("advisory body with secondary layer fallback → advisory + cause", () => {
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_PROVISIONAL,
      publicationState: "advisory",
      finalAnswerBody: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "canonical_synthesized_output",
      secondaryLayerIncomplete: true,
    });
    expect(out.kind).toBe("delivered_advisory");
    expect(out.advisoryCauses).toContain("secondary_layer_incomplete");
  });

  it("advisory body with confidence softening → advisory + cause", () => {
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_PROVISIONAL,
      publicationState: "advisory",
      finalAnswerBody: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "canonical_synthesized_output",
      confidenceSoftened: true,
    });
    expect(out.kind).toBe("delivered_advisory");
    expect(out.advisoryCauses).toContain("confidence_softened");
  });
});

// Task #1016 — persisted publicationState is the canonical kind authority.
// Re-derived trust signals (advisory causes from tier / overrides) must
// NOT silently flip the rendered kind. When they disagree, the resolver
// emits a structured warning and renders the persisted state.
describe("resolvePublicOutcome — persisted publicationState authority (Task #1016)", () => {
  it("persisted certified + secondaryLayerIncomplete → delivered_certified (warning emitted)", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_CERTIFIED,
      publicationState: "certified",
      finalAnswerBody: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "canonical_synthesized_output",
      secondaryLayerIncomplete: true,
    });
    expect(out.kind).toBe("delivered_certified");
    expect(out.advisoryCauses).toEqual([]);
    expect(warnSpy).toHaveBeenCalled();
    expect(warnSpy.mock.calls[0]?.[0]).toContain("TASK1016");
    warnSpy.mockRestore();
  });

  it("persisted certified + confidenceSoftened → delivered_certified (warning emitted)", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_CERTIFIED,
      publicationState: "certified",
      finalAnswerBody: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "canonical_synthesized_output",
      confidenceSoftened: true,
    });
    expect(out.kind).toBe("delivered_certified");
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("persisted advisory + tier=certified → delivered_advisory (persisted wins)", () => {
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_CERTIFIED,
      publicationState: "advisory",
      finalAnswerBody: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "canonical_synthesized_output",
    });
    expect(out.kind).toBe("delivered_advisory");
  });

  it("persisted withheld + substantive body → withheld_refused (persisted wins, warning emitted)", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_PROVISIONAL,
      publicationState: "withheld",
      finalAnswerBody: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "canonical_synthesized_output",
    });
    expect(out.kind).toBe("withheld_refused");
    expect(warnSpy).toHaveBeenCalled();
    expect(warnSpy.mock.calls[0]?.[0]).toContain("TASK1016");
    warnSpy.mockRestore();
  });

  it("legacy null publicationState resolves pessimistically to advisory (never certified)", () => {
    // Task #2227 (Step 4): a missing publicationState must never fail open to
    // Certified based on tier alone. Certified requires an explicit certified
    // publicationState; a null column resolves to advisory.
    const certifiedOut = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_CERTIFIED,
      publicationState: null,
      finalAnswerBody: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "canonical_synthesized_output",
    });
    expect(certifiedOut.kind).toBe("delivered_advisory");

    const advisoryOut = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_PROVISIONAL,
      publicationState: null,
      finalAnswerBody: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "canonical_synthesized_output",
    });
    expect(advisoryOut.kind).toBe("delivered_advisory");
  });
});

describe("resolvePublicOutcome — withhold paths", () => {
  it("hard withhold with specific reason → withheld_refused + matching summary", () => {
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_FAILED,
      publicationState: "withheld",
      withholdReason: "safety",
      finalAnswerBody: null,
      finalPublicAnswerSource: "withhold_message",
    });
    expect(out.kind).toBe("withheld_refused");
    expect(out.refusalReasonCode).toBe("safety");
    expect(out.refusalSummary).toBe(WITHHOLD_REASON_USER_LINES.safety);
  });

  it("withhold without reason code → generic 'other' line", () => {
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_FAILED,
      publicationState: "withheld",
      finalAnswerBody: null,
      finalPublicAnswerSource: "withhold_message",
    });
    expect(out.kind).toBe("withheld_refused");
    expect(out.refusalSummary).toBe(WITHHOLD_REASON_USER_LINES.other);
  });

  it.each(Object.keys(WITHHOLD_REASON_USER_LINES))(
    "every withhold-reason key resolves to its locked line: %s",
    (reasonKey) => {
      const out = resolvePublicOutcome({
        terminalAssessment: ASSESSMENT_FAILED,
        publicationState: "withheld",
        withholdReason: reasonKey,
        finalAnswerBody: null,
        finalPublicAnswerSource: "withhold_message",
      });
      expect(out.kind).toBe("withheld_refused");
      expect(out.refusalSummary).toBe(
        (WITHHOLD_REASON_USER_LINES as Record<string, string>)[reasonKey],
      );
    },
  );

  it("withhold-message source overrides any apparent body content", () => {
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_FAILED,
      publicationState: "withheld",
      finalAnswerBody: SUBSTANTIVE_BODY, // body present but source says withhold
      finalPublicAnswerSource: "withhold_message",
    });
    expect(out.kind).toBe("withheld_refused");
  });
});

describe("non-negotiable rule: substantive answer ⇒ kind ≠ withheld_refused", () => {
  // Property-style injection — exhaustive over publicationState and tier
  // combinations that could conceivably trigger a withhold flip.
  // Task #1016: persisted publicationState='withheld' is now authoritative
  // and a substantive body cannot override it (the read-layer mask is
  // exactly what the migration removes), so the property holds only for
  // non-withheld persisted states + the legacy null fallback.
  const PUB_STATES = ["certified", "advisory", null] as const;
  const TIERS = ["certified", "advisory", "withheld"] as const;

  for (const publicationState of PUB_STATES) {
    for (const tier of TIERS) {
      it(`(publicationState=${publicationState}, tier=${tier}) substantive body cannot be withheld`, () => {
        const assessment: TerminalAssessment = {
          ...ASSESSMENT_PROVISIONAL,
          delivery_tier: tier,
          usable_answer_exists: true,
        };
        const input: ResolvePublicOutcomeInput = {
          terminalAssessment: assessment,
          publicationState,
          finalAnswerBody: SUBSTANTIVE_BODY,
          // Source is explicitly NOT withhold_message — body is real.
          finalPublicAnswerSource: "canonical_synthesized_output",
          // Throw a withhold reason in too — must not flip the kind.
          withholdReason: "missing_core_content",
        };
        const out = resolvePublicOutcome(input);
        expect(out.kind).not.toBe("withheld_refused");
      });
    }
  }

  it("empty body + withhold-message source → withheld_refused (rule still satisfied)", () => {
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_FAILED,
      publicationState: "withheld",
      finalAnswerBody: "",
      finalPublicAnswerSource: "withhold_message",
    });
    expect(out.kind).toBe("withheld_refused");
  });
});

describe("export block contract", () => {
  it("certified outcome serializes without refusal fields", () => {
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_CERTIFIED,
      publicationState: "certified",
      finalAnswerBody: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "canonical_synthesized_output",
    });
    const block = publicOutcomeToExportBlock(out);
    expect(block.kind).toBe("delivered_certified");
    expect(block.refusal_reason_code).toBeUndefined();
    expect(block.refusal_summary).toBeUndefined();
    expect(block.provenance_note).toBeUndefined();
  });

  it("advisory + recovery serializes with provenance line", () => {
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_PROVISIONAL,
      publicationState: "advisory",
      finalAnswerBody: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "synthesized_output",
      bestDecisionPayloadUsed: true,
      finalAnswerWouldBeAbsentWithoutPayload: true,
    });
    const block = publicOutcomeToExportBlock(out);
    expect(block.kind).toBe("delivered_advisory");
    expect(block.provenance_note).toBeDefined();
    expect(block.advisory_causes).toContain("snapshot_recovery_used");
  });

  it("withhold serializes with refusal fields", () => {
    const out = resolvePublicOutcome({
      terminalAssessment: ASSESSMENT_FAILED,
      publicationState: "withheld",
      withholdReason: "contradiction",
      finalAnswerBody: null,
      finalPublicAnswerSource: "withhold_message",
    });
    const block = publicOutcomeToExportBlock(out);
    expect(block.refusal_reason_code).toBe("contradiction");
    expect(block.refusal_summary).toBe(WITHHOLD_REASON_USER_LINES.contradiction);
  });
});

describe("advisory taxonomy", () => {
  it("taxonomy stays bounded (≤6 codes)", () => {
    expect(ADVISORY_CAUSE_CODES.length).toBeLessThanOrEqual(6);
  });
  it("taxonomy is a stable, sorted-by-meaning list", () => {
    expect(ADVISORY_CAUSE_CODES).toEqual([
      "partial_certification",
      "snapshot_recovery_used",
      "secondary_layer_incomplete",
      "confidence_softened",
    ]);
  });
});
