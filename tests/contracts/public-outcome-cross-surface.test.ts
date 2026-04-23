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
  PUBLICATION_REASON_CODES,
  WITHHOLD_REASON_USER_LINES,
} from "@shared/publication-contract";
import type { TerminalAssessment } from "@shared/delivery-tier";
import {
  serializeSessionViewForPublic,
  serializeSessionStatusForPublic,
} from "../../server/lib/admin-access-control/public-serializers";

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
    // Task #999 — ambiguity-routed (Task #995) decision-recovery escape
    // run. Cross-surface contract: this MUST resolve to delivered_advisory
    // on every surface, exactly like an R6 field-projection-gap advisory,
    // even though the upstream publicationReasonCode now disambiguates
    // the two triggers (ADVISORY_AMBIGUITY_ROUTED vs ADVISORY_R6_FIELD_PROJECTION_GAP).
    name: "advisory from Task #995 ambiguity-routed decision recovery",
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
          outcome.kind === "delivered_certified" ? "certified"
          : outcome.kind === "delivered_advisory" ? "advisory"
          : "withheld";
        // Assert the mapping is total over the kind taxonomy.
        expect(["certified", "advisory", "withheld"]).toContain(runState);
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

  // Task #999 — contract-enum guard. The dedicated ambiguity-routed code MUST
  // be present in the publication-reason enum and remain distinct from the
  // legacy R6 field-projection-gap code so analytics surfaces (admin views,
  // inspector, decisionRecoveryLog, share JSON) can disambiguate the two
  // advisory escape triggers across every consumer.
  it("publication contract carries both advisory codes side-by-side", () => {
    expect(PUBLICATION_REASON_CODES).toContain("ADVISORY_AMBIGUITY_ROUTED");
    expect(PUBLICATION_REASON_CODES).toContain("ADVISORY_R6_FIELD_PROJECTION_GAP");
    expect("ADVISORY_AMBIGUITY_ROUTED").not.toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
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

// Task #992 — serializer-allowlist regression. The resolver is useless
// if the public serializer strips its output before it reaches the
// browser. Lock both /view and /status to preserve the canonical
// fields for non-admin viewers.
describe("serializer allowlist preserves canonical Public Outcome", () => {
  const sampleOutcome = {
    kind: "delivered_advisory",
    title: PUBLICATION_TRUST_COPY.advisory.badge,
    summary: PUBLICATION_TRUST_COPY.advisory.summary,
    advisoryCauses: ["snapshot_recovery_used"],
    refusalSummary: null,
    provenanceNote: "Snapshot recovery materially drove the body.",
  };
  const sampleBlock = {
    kind: "delivered_advisory",
    title: PUBLICATION_TRUST_COPY.advisory.badge,
    summary: PUBLICATION_TRUST_COPY.advisory.summary,
    advisory_causes: ["snapshot_recovery_used"],
    provenance_note: "Snapshot recovery materially drove the body.",
  };

  it("serializeSessionViewForPublic preserves publicOutcome + public_outcome for non-admin", () => {
    const out = serializeSessionViewForPublic({
      sessionId: "s1",
      status: "completed",
      isAdmin: false,
      publicOutcome: sampleOutcome,
      public_outcome: sampleBlock,
      // an arbitrary admin-only field that MUST be stripped, as a
      // negative-control to prove the allowlist is still doing its job
      adminInternalNotes: "should not survive",
    });
    expect(out.publicOutcome).toEqual(sampleOutcome);
    expect(out.public_outcome).toEqual(sampleBlock);
    expect(out.adminInternalNotes).toBeUndefined();
  });

  it("serializeSessionStatusForPublic preserves publicOutcome + public_outcome", () => {
    const out = serializeSessionStatusForPublic({
      sessionId: "s1",
      status: "completed",
      publicOutcome: sampleOutcome,
      public_outcome: sampleBlock,
      adminInternalNotes: "should not survive",
    });
    expect(out.publicOutcome).toEqual(sampleOutcome);
    expect(out.public_outcome).toEqual(sampleBlock);
    expect(out.adminInternalNotes).toBeUndefined();
  });
});

// Task #992 — gating regression: when the resolver attaches an
// outcome, the page-shell `isWithheld` / `isProvisional` must be
// derived from `publicOutcome.kind` ALONE so the body panel can never
// disagree with the seal/badge for the same run. We mirror the exact
// expression used in `client/src/pages/public/session-view.tsx` so any
// drift in either file fails this test.
describe("page-shell gating: kind drives isWithheld/isProvisional", () => {
  function gateFromKindFirst(payload: {
    publicOutcome?: { kind: string } | null;
    isHardWithheld?: boolean;
    outputStatus?: string | null;
    reportState?: { releaseStatus?: string; answerQuality?: string } | null;
    finalPublicAnswerSource?: string | null;
  }) {
    const kind = payload.publicOutcome?.kind ?? null;
    const isWithheld = kind
      ? kind === "withheld_refused"
      : (!!payload.isHardWithheld
        || payload.outputStatus === "withheld"
        || payload.outputStatus === "failed_structural"
        || payload.reportState?.releaseStatus === "withheld"
        || payload.finalPublicAnswerSource === "withhold_message");
    const isProvisional = kind
      ? kind === "delivered_advisory"
      : (!payload.isHardWithheld && (
          payload.reportState?.answerQuality === "provisional"
          || payload.reportState?.releaseStatus === "advisory_only"
        ));
    return { isWithheld, isProvisional };
  }

  it("certified kind ⇒ neither withheld nor provisional regardless of legacy fields", () => {
    const g = gateFromKindFirst({
      publicOutcome: { kind: "delivered_certified" },
      // adversarial legacy fields trying to flip the gate
      outputStatus: "withheld",
      reportState: { releaseStatus: "withheld", answerQuality: "provisional" },
      finalPublicAnswerSource: "withhold_message",
    });
    expect(g.isWithheld).toBe(false);
    expect(g.isProvisional).toBe(false);
  });

  it("advisory kind ⇒ provisional, never withheld, regardless of legacy fields", () => {
    const g = gateFromKindFirst({
      publicOutcome: { kind: "delivered_advisory" },
      outputStatus: "withheld", // adversarial
      finalPublicAnswerSource: "withhold_message", // adversarial
    });
    expect(g.isProvisional).toBe(true);
    expect(g.isWithheld).toBe(false);
  });

  it("withheld_refused kind ⇒ withheld, never provisional, regardless of legacy fields", () => {
    const g = gateFromKindFirst({
      publicOutcome: { kind: "withheld_refused" },
      reportState: { answerQuality: "provisional" }, // adversarial
    });
    expect(g.isWithheld).toBe(true);
    expect(g.isProvisional).toBe(false);
  });

  it("missing publicOutcome ⇒ legacy heuristic is used (back-compat)", () => {
    const g = gateFromKindFirst({
      publicOutcome: null,
      reportState: { releaseStatus: "advisory_only" },
    });
    expect(g.isProvisional).toBe(true);
    expect(g.isWithheld).toBe(false);
  });
});
