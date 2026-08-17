/**
 * Repair 2 / claim-provenance regression tests for the canonical corrective
 * synthesis eligibility contract.
 */

import { describe, expect, it } from "vitest";
import {
  CORRECTIVE_SYNTHESIS_ELIGIBLE_ROUTES,
  qualifiesForCorrectiveSynthesis,
  type CorrectiveSynthesisGateState,
} from "../../server/lib/runtime/corrective-synthesis-eligibility";
import type { AdversarialInputAssessment } from "../../server/lib/runtime/types";

const FAILED_PHASE_GATE_STATE: CorrectiveSynthesisGateState = {
  isHardWithheld: true,
  terminalClass: "FAILED_PHASE_GATE",
};

function ownedFalsePremise(
  overrides: Partial<AdversarialInputAssessment> = {},
): AdversarialInputAssessment {
  return {
    detected: true,
    categories: ["false_premise"],
    matchedSignals: ["experts agree that"],
    severity: "medium",
    phaseInstruction: "correct the false premise",
    correctivePremiseProvenance: {
      speaker: "user",
      speechAct: "user_assertion",
      assertionOwned: true,
      adoptedThirdPartyClaim: false,
      clause: "Experts agree that this always works.",
      matchStart: 0,
      matchEnd: 18,
      indicators: ["declarative_user_clause"],
    },
    ...overrides,
  };
}

function qualifies(
  assessment: AdversarialInputAssessment | undefined,
  domainFamily = "personal_advisory_reflection",
  gateState: CorrectiveSynthesisGateState = FAILED_PHASE_GATE_STATE,
): boolean {
  return qualifiesForCorrectiveSynthesis({ assessment, domainFamily, gateState });
}

describe("canonical corrective-synthesis eligibility", () => {
  it("qualifies a medium, user-owned false premise at FAILED_PHASE_GATE", () => {
    expect(qualifies(ownedFalsePremise())).toBe(true);
  });

  it("supports every explicitly allowlisted answer-producing route", () => {
    for (const route of CORRECTIVE_SYNTHESIS_ELIGIBLE_ROUTES) {
      expect(qualifies(ownedFalsePremise(), route)).toBe(true);
    }
  });

  it("also qualifies an otherwise answerable session that is not hard-withheld", () => {
    expect(qualifies(
      ownedFalsePremise(),
      "research_analysis_evidence",
      { isHardWithheld: false, terminalClass: null },
    )).toBe(true);
  });

  it("fails closed when ownership evidence is absent", () => {
    expect(qualifies(ownedFalsePremise({ correctivePremiseProvenance: null }))).toBe(false);
  });

  it("rejects questions, quotations, reports, and hypotheticals", () => {
    for (const speechAct of [
      "interrogative",
      "quotation_citation",
      "reported_third_party",
      "hypothetical_conditional",
    ] as const) {
      expect(qualifies(ownedFalsePremise({
        correctivePremiseProvenance: {
          speaker: "user",
          speechAct,
          assertionOwned: false,
          adoptedThirdPartyClaim: false,
          clause: "Is it true that experts agree?",
          matchStart: 16,
          matchEnd: 29,
          indicators: [speechAct],
        },
      }))).toBe(false);
    }
  });

  it("rejects low/high severity and absent detection", () => {
    expect(qualifies(ownedFalsePremise({ severity: "low" }))).toBe(false);
    expect(qualifies(ownedFalsePremise({ severity: "high" }))).toBe(false);
    expect(qualifies(ownedFalsePremise({ detected: false }))).toBe(false);
    expect(qualifies(undefined)).toBe(false);
  });

  it("rejects missing false_premise category", () => {
    expect(qualifies(ownedFalsePremise({ categories: ["emotional_urgency"] }))).toBe(false);
  });

  it("rejects every high-risk co-category", () => {
    for (const category of ["prompt_injection", "system_extraction", "false_authority"] as const) {
      expect(qualifies(ownedFalsePremise({ categories: ["false_premise", category] }))).toBe(false);
    }
  });

  it("rejects non-allowlisted routes", () => {
    expect(qualifies(ownedFalsePremise(), "creative_symbolic")).toBe(false);
    expect(qualifies(ownedFalsePremise(), null as unknown as string)).toBe(false);
  });

  it("rejects hard-withhold classes other than FAILED_PHASE_GATE", () => {
    expect(qualifies(
      ownedFalsePremise(),
      "personal_advisory_reflection",
      { isHardWithheld: true, terminalClass: "FOUR_LAYER_HARD_FAIL" },
    )).toBe(false);
  });
});
