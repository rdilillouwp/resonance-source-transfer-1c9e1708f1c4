// ═══════════════════════════════════════════════════════════════════════════
// G1 — Published label matches the persisted body.
//
// User-visible claim: a result labeled certified/advisory/withheld/failed
// always carries a body consistent with that label.
//
// P1 (causal production): checkPublicationStateInvariants evaluates the exact
//     (publicationState, body, causes) triple that is about to be persisted
//     and recommends a reroute on contradiction — the label the user sees is
//     produced by this check, not stamped independently of the body.
// P2 (receipt provability): assertValidPublicationOutcome throws BEFORE a
//     contradictory row can be written, so every persisted receipt satisfies
//     the triple by construction and the invariant is re-checkable against
//     any stored outcome.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  checkPublicationStateInvariants,
  assertValidPublicationOutcome,
} from "../../../server/lib/runtime/terminal-outcome/persist-terminal-outcome";
import { FAILURE_ENVELOPE_FINAL_ANSWER } from "../../../shared/terminal-outcome";
import {
  buildTerminalOutcome,
  CERTIFIED_BODY,
  COLLAPSED_BODY,
  TINY_BODY,
} from "./fixtures";

const codes = (
  v: ReturnType<typeof checkPublicationStateInvariants>,
): string[] => v.map((x) => x.invariantCode);

describe("G1/P1 — checkPublicationStateInvariants produces the label from the body", () => {
  it("certified + substantive body (≥750) → no violations", () => {
    const out = buildTerminalOutcome();
    expect(checkPublicationStateInvariants(out, CERTIFIED_BODY)).toEqual([]);
  });

  it("certified + collapsed stub body (300–749) → CERTIFIED_OUTPUT_COLLAPSE, rerouted to failed", () => {
    const out = buildTerminalOutcome();
    const v = checkPublicationStateInvariants(out, COLLAPSED_BODY);
    expect(codes(v)).toContain("CERTIFIED_OUTPUT_COLLAPSE");
    expect(v.find((x) => x.invariantCode === "CERTIFIED_OUTPUT_COLLAPSE")?.recommendation).toBe("failed");
  });

  it("certified + tiny body (<300) → CERTIFIED_BODY_TOO_SHORT", () => {
    const out = buildTerminalOutcome();
    expect(codes(checkPublicationStateInvariants(out, TINY_BODY))).toContain(
      "CERTIFIED_BODY_TOO_SHORT",
    );
  });

  it("certified + blocking-validator causes → CERTIFIED_WITH_WITHHOLD_CAUSES (label cannot outrank blockers)", () => {
    const out = buildTerminalOutcome({ withheldCauses: ["validator_blocked"] });
    const v = checkPublicationStateInvariants(out, CERTIFIED_BODY);
    expect(codes(v)).toContain("CERTIFIED_WITH_WITHHOLD_CAUSES");
  });

  it("advisory + substantive body + logged degradation reason → no violations", () => {
    const out = buildTerminalOutcome({
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
      validationResult: "ADVISORY",
      confidencePosture: "useful_but_conditional",
      advisoryCauses: ["trust_degraded"],
    });
    expect(checkPublicationStateInvariants(out, CERTIFIED_BODY)).toEqual([]);
  });

  it("advisory + collapsed stub body → ADVISORY_OUTPUT_COLLAPSE (stubs cannot ship as guidance)", () => {
    const out = buildTerminalOutcome({
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
      advisoryCauses: ["trust_degraded"],
    });
    expect(codes(checkPublicationStateInvariants(out, COLLAPSED_BODY))).toContain(
      "ADVISORY_OUTPUT_COLLAPSE",
    );
  });

  it("advisory with NO degradation reason → ADVISORY_NO_DEGRADATION_REASON (downgrade must be earned by a cause)", () => {
    const out = buildTerminalOutcome({
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
      advisoryCauses: [],
    });
    expect(codes(checkPublicationStateInvariants(out, CERTIFIED_BODY))).toContain(
      "ADVISORY_NO_DEGRADATION_REASON",
    );
  });

  it("withheld + substantive non-refusal body → WITHHELD_WITH_NONEMPTY_BODY (no silent suppression of usable answers)", () => {
    const out = buildTerminalOutcome({
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_VALIDATION",
      withheldCauses: ["validator_blocked"],
      sourceAnswerType: "substantive_answer",
    });
    expect(codes(checkPublicationStateInvariants(out, CERTIFIED_BODY))).toContain(
      "WITHHELD_WITH_NONEMPTY_BODY",
    );
  });

  it("withheld safety refusal keeps its refusal body → no violations", () => {
    const out = buildTerminalOutcome({
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_SAFETY",
      withheldCauses: ["safety_refusal"],
      sourceAnswerType: "safety_refusal",
    });
    expect(
      checkPublicationStateInvariants(out, "I can't help with that request."),
    ).toEqual([]);
  });

  it("withheld + null body → no violations", () => {
    const out = buildTerminalOutcome({
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_VALIDATION",
      withheldCauses: ["validator_blocked"],
    });
    expect(checkPublicationStateInvariants(out, null)).toEqual([]);
  });

  it("failed + locked failure envelope + failureCause → no violations", () => {
    const out = buildTerminalOutcome({
      publicationState: "failed",
      status: "failed",
      publicationReasonCode: "",
      failureCause: "ProviderTimeoutError: upstream timed out",
    });
    expect(
      checkPublicationStateInvariants(out, FAILURE_ENVELOPE_FINAL_ANSWER),
    ).toEqual([]);
  });

  it("failed + non-envelope substantive body → FAILED_WITH_NONEMPTY_BODY (content cannot be discarded under a failure label)", () => {
    const out = buildTerminalOutcome({
      publicationState: "failed",
      status: "failed",
      failureCause: "boom",
    });
    expect(codes(checkPublicationStateInvariants(out, CERTIFIED_BODY))).toContain(
      "FAILED_WITH_NONEMPTY_BODY",
    );
  });

  it("failed with neither failureCause nor reason code → FAILED_WITHOUT_ERROR_CAUSE (unclassified failures are rejected)", () => {
    const out = buildTerminalOutcome({
      publicationState: "failed",
      status: "failed",
      publicationReasonCode: "",
      failureCause: null,
    });
    expect(codes(checkPublicationStateInvariants(out, null))).toContain(
      "FAILED_WITHOUT_ERROR_CAUSE",
    );
  });
});

describe("G1/P2 — assertValidPublicationOutcome fail-closes before persist", () => {
  it("valid certified outcome persists without throwing", () => {
    expect(() =>
      assertValidPublicationOutcome(buildTerminalOutcome(), CERTIFIED_BODY),
    ).not.toThrow();
  });

  it("non-failed state with empty reason code → PUBLICATION_REASON_CODE_MISSING", () => {
    const out = buildTerminalOutcome({
      publicationState: "advisory",
      publicationReasonCode: "",
      advisoryCauses: ["trust_degraded"],
    });
    expect(() => assertValidPublicationOutcome(out, CERTIFIED_BODY)).toThrow(
      /PUBLICATION_REASON_CODE_MISSING/,
    );
  });

  it("withheld with no cause → WITHHELD_WITHOUT_CAUSE", () => {
    const out = buildTerminalOutcome({
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_VALIDATION",
      withheldCauses: [],
    });
    expect(() => assertValidPublicationOutcome(out, null)).toThrow(
      /WITHHELD_WITHOUT_CAUSE/,
    );
  });

  it("withheld with the forbidden placeholder cause → WITHHELD_UNSPECIFIED_CAUSE", () => {
    const out = buildTerminalOutcome({
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_VALIDATION",
      withheldCauses: ["withheld_unspecified"],
    });
    expect(() => assertValidPublicationOutcome(out, null)).toThrow(
      /WITHHELD_UNSPECIFIED_CAUSE/,
    );
  });

  it("advisory with no cause → ADVISORY_WITHOUT_CAUSE", () => {
    const out = buildTerminalOutcome({
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
      advisoryCauses: [],
    });
    expect(() => assertValidPublicationOutcome(out, CERTIFIED_BODY)).toThrow(
      /ADVISORY_WITHOUT_CAUSE/,
    );
  });

  it("advisory with an empty body → ADVISORY_WITH_EMPTY_BODY (no empty guidance releases)", () => {
    const out = buildTerminalOutcome({
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
      advisoryCauses: ["trust_degraded"],
    });
    expect(() => assertValidPublicationOutcome(out, "   ")).toThrow(
      /ADVISORY_WITH_EMPTY_BODY/,
    );
  });

  it("P2 determinism: the same receipt produces the same verdict on re-check", () => {
    const bad = buildTerminalOutcome({
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_VALIDATION",
      withheldCauses: [],
    });
    for (let i = 0; i < 3; i++) {
      expect(() => assertValidPublicationOutcome(bad, null)).toThrow(
        /WITHHELD_WITHOUT_CAUSE/,
      );
    }
    const good = buildTerminalOutcome();
    for (let i = 0; i < 3; i++) {
      expect(() => assertValidPublicationOutcome(good, CERTIFIED_BODY)).not.toThrow();
    }
  });
});
