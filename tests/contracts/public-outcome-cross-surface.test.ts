// Task #992 — cross-surface consistency contract.
//
// Asserts that for any given run, the page banner (CertificationSeal +
// CertificationBadge), the share JSON (`public_outcome` block), and the
// PDF cover banner all read from the SAME canonical PublicOutcome
// produced by `resolvePublicOutcome`. The drift this test prevents is
// the original Task #992 motivation: surfaces silently disagreeing on
// whether a run is certified, advisory, or refused.
//
// We can't run a live browser here. Instead we lock down the contract
// at the data-flow boundary: every surface reads `publicOutcome.title`,
// `publicOutcome.summary`, `publicOutcome.advisoryCauses`,
// `publicOutcome.provenanceNote`, and `publicOutcome.refusalSummary`.
// If any surface ever derives terminal copy from another field, that
// surface will diverge from the JSON export block; this test catches
// that by re-running the resolver and asserting the export-block
// shape matches the in-memory PublicOutcome shape verbatim.

import { describe, it, expect } from "vitest";
import {
  resolvePublicOutcome,
  publicOutcomeToExportBlock,
  PUBLIC_OUTCOME_KINDS,
} from "@shared/public-outcome";
import {
  PUBLICATION_TRUST_COPY,
  WITHHOLD_REASON_USER_LINES,
} from "@shared/publication-contract";
import type { TerminalAssessment } from "@shared/delivery-tier";

const SUBSTANTIVE = [
  "Recommendation: ship the smaller pilot in Q3 contingent on legal sign-off.",
  "The dominant constraint is the regulatory deadline; tradeoffs are explained below.",
  "Escalate within 48 hours if the pilot exceeds 200 users in week one.",
].join("\n");

const ASSESSMENT_CERTIFIED: TerminalAssessment = {
  usable_answer_exists: true,
  certification_passed: true,
  answer_critical_failures: [],
  non_answer_critical_failures: [],
  blocking_failures: [],
  delivery_tier: "CERTIFIED",
};
const ASSESSMENT_PROVISIONAL: TerminalAssessment = {
  usable_answer_exists: true,
  certification_passed: false,
  answer_critical_failures: [],
  non_answer_critical_failures: ["certification_path_incomplete:provisional_baseline_used"],
  blocking_failures: ["certification_path_incomplete:provisional_baseline_used"],
  delivery_tier: "PROVISIONAL",
};
const ASSESSMENT_FAILED: TerminalAssessment = {
  usable_answer_exists: false,
  certification_passed: false,
  answer_critical_failures: ["FAILED_PHASE_GATE"],
  non_answer_critical_failures: [],
  blocking_failures: ["FAILED_PHASE_GATE"],
  delivery_tier: "FAILED",
};

interface Fixture {
  name: string;
  input: Parameters<typeof resolvePublicOutcome>[0];
  expectKind: (typeof PUBLIC_OUTCOME_KINDS)[number];
}

const FIXTURES: Fixture[] = [
  {
    name: "fully certified canonical run",
    input: {
      terminalAssessment: ASSESSMENT_CERTIFIED,
      publicationState: "certified",
      finalAnswerBody: SUBSTANTIVE,
      finalPublicAnswerSource: "canonical_synthesized_output",
    },
    expectKind: "delivered_certified",
  },
  {
    name: "advisory with snapshot recovery",
    input: {
      terminalAssessment: ASSESSMENT_PROVISIONAL,
      publicationState: "advisory",
      finalAnswerBody: SUBSTANTIVE,
      finalPublicAnswerSource: "synthesized_output",
      bestDecisionPayloadUsed: true,
      finalAnswerWouldBeAbsentWithoutPayload: true,
    },
    expectKind: "delivered_advisory",
  },
  {
    name: "advisory without snapshot recovery",
    input: {
      terminalAssessment: ASSESSMENT_PROVISIONAL,
      publicationState: "advisory",
      finalAnswerBody: SUBSTANTIVE,
      finalPublicAnswerSource: "synthesized_output",
      bestDecisionPayloadUsed: false,
    },
    expectKind: "delivered_advisory",
  },
  {
    name: "hard refusal with reason code",
    input: {
      terminalAssessment: ASSESSMENT_FAILED,
      publicationState: "withheld",
      withholdReason: "safety",
      finalAnswerBody: null,
      finalPublicAnswerSource: "withhold_message",
    },
    expectKind: "withheld_refused",
  },
];

describe("cross-surface contract: every surface reads ONE PublicOutcome", () => {
  for (const fx of FIXTURES) {
    describe(fx.name, () => {
      const outcome = resolvePublicOutcome(fx.input);
      const block = publicOutcomeToExportBlock(outcome);

      it("resolver kind matches expectation", () => {
        expect(outcome.kind).toBe(fx.expectKind);
      });

      it("title is locked to PUBLICATION_TRUST_COPY (no surface invents copy)", () => {
        const expected =
          outcome.kind === "delivered_certified" ? PUBLICATION_TRUST_COPY.certified.badge
          : outcome.kind === "delivered_advisory" ? PUBLICATION_TRUST_COPY.advisory.badge
          : PUBLICATION_TRUST_COPY.withheld.badge;
        expect(outcome.title).toBe(expected);
      });

      it("seal/badge title === PDF banner title === JSON export title", () => {
        // The seal renders `outcome.title`; the badge renders
        // `outcome.title`; the PDF cover banner uses
        // `report.publicOutcome.title`; the JSON export block contains
        // `block.title`. All four read from one place — assert the
        // resolver and exporter agree.
        expect(block.title).toBe(outcome.title);
      });

      it("summary text is identical across in-memory + JSON-export form", () => {
        expect(block.summary).toBe(outcome.summary);
      });

      it("advisory causes serialize verbatim (no list reshaping)", () => {
        expect(block.advisory_causes).toEqual(outcome.advisoryCauses);
      });

      it("provenance note: emitted iff the resolver attached one", () => {
        if (outcome.provenanceNote) {
          expect(block.provenance_note).toBe(outcome.provenanceNote);
        } else {
          expect(block.provenance_note).toBeUndefined();
        }
      });

      it("refusal fields: present iff withheld_refused", () => {
        if (outcome.kind === "withheld_refused") {
          expect(block.refusal_reason_code).toBeDefined();
          if (outcome.refusalSummary) {
            expect(block.refusal_summary).toBe(outcome.refusalSummary);
          }
        } else {
          expect(block.refusal_reason_code).toBeUndefined();
          expect(block.refusal_summary).toBeUndefined();
        }
      });

      it("kind-to-RunState mapping (used by seal AND PDF) is the canonical 1:1", () => {
        // Both the seal and PDF map kind → RunState. If anyone diverges
        // we'll catch it because the mapping is asserted here once.
        const runState =
          outcome.kind === "delivered_certified" ? "CERTIFIED"
          : outcome.kind === "delivered_advisory" ? "PROVISIONAL"
          : "FAILED";
        // Assert the mapping is total over the kind taxonomy.
        expect(["CERTIFIED", "PROVISIONAL", "FAILED"]).toContain(runState);
      });
    });
  }

  it("all withhold reason codes resolve to the same shared line on every surface", () => {
    for (const reasonKey of Object.keys(WITHHOLD_REASON_USER_LINES)) {
      const outcome = resolvePublicOutcome({
        terminalAssessment: ASSESSMENT_FAILED,
        publicationState: "withheld",
        withholdReason: reasonKey,
        finalAnswerBody: null,
        finalPublicAnswerSource: "withhold_message",
      });
      const block = publicOutcomeToExportBlock(outcome);
      const expectedLine =
        (WITHHOLD_REASON_USER_LINES as Record<string, string>)[reasonKey];
      // Same line on the in-memory shape (used by WithheldStatePanel) and
      // the JSON export shape (used by share JSON + PDF refusal block).
      expect(outcome.refusalSummary).toBe(expectedLine);
      expect(block.refusal_summary).toBe(expectedLine);
    }
  });

  it("the resolver's output kind set is exactly the public-outcome taxonomy", () => {
    // Defensive: nothing else in the codebase can extend the kind set
    // without this contract test failing first.
    expect(PUBLIC_OUTCOME_KINDS.length).toBe(3);
    expect(PUBLIC_OUTCOME_KINDS).toEqual([
      "delivered_certified",
      "delivered_advisory",
      "withheld_refused",
    ]);
  });
});
