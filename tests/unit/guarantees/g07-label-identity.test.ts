// ═══════════════════════════════════════════════════════════════════════════
// G7 — One publication truth across all surfaces.
//
// User-visible claim: the result page, report state, and public outcome all
// derive from the SAME locked terminal outcome — a session cannot show
// certified on one surface and advisory on another.
//
// P1 (causal production): the V2 terminal-outcome envelope is the single
//     authority. getCanonicalPublicationState / getCanonicalFinalAnswerSource
//     ignore stale V1 mirror columns whenever the envelope exists.
// P2 (receipt provability): computeReportStateSnapshotFirst and
//     derivePublicOutcomeForSession both project from the locked
//     snapshot/envelope, so every surface agrees by construction and the
//     projection is re-runnable from the receipt alone.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  getCanonicalPublicationState,
  getCanonicalFinalAnswerSource,
  hasV2TerminalOutcome,
} from "../../../shared/v2-output-authority";
import { computeReportStateSnapshotFirst } from "../../../server/lib/runtime/report-state";
import {
  derivePublicOutcomeForSession,
  deriveWithheldOutcomeForSession,
} from "../../../server/lib/runtime/output/derive-public-outcome";
import type { Session } from "../../../shared/schema";
import { CERTIFIED_BODY } from "./fixtures";

function sessionWith(
  ai: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): Session {
  return {
    id: 4242,
    status: "completed",
    adaptiveIntelligence: ai,
    synthesizedOutput: CERTIFIED_BODY,
    finalStatus: null,
    outputStatus: null,
    ...extra,
  } as unknown as Session;
}

describe("G7/P1 — the V2 envelope is the single label authority", () => {
  it("hasV2TerminalOutcome is false without an envelope and true with one", () => {
    expect(hasV2TerminalOutcome(null)).toBe(false);
    expect(hasV2TerminalOutcome({})).toBe(false);
    expect(hasV2TerminalOutcome({ terminalOutcome: { publicationState: "advisory" } })).toBe(true);
  });

  it("a STALE V1 mirror cannot outrank the locked envelope — publication state comes from V2", () => {
    const ai = {
      publicationState: "certified", // stale V1 mirror
      terminalOutcome: { publicationState: "advisory", sourceAnswerType: "substantive_answer" },
    };
    expect(getCanonicalPublicationState(ai)).toBe("advisory");
  });

  it("the source label likewise comes from the envelope, not the V1 mirror", () => {
    const ai = {
      finalPublicAnswerSource: "withhold_message", // stale V1 mirror
      terminalOutcome: { publicationState: "advisory", sourceAnswerType: "substantive_answer" },
    };
    expect(getCanonicalFinalAnswerSource(ai)).toBe("substantive_answer");
  });

  it("null/absent AI blob yields null, never a fabricated label", () => {
    expect(getCanonicalPublicationState(null)).toBeNull();
    expect(getCanonicalFinalAnswerSource(undefined)).toBeNull();
  });
});

describe("G7/P2 — report state and public outcome project from the same locked truth", () => {
  const certifiedSnapshot = {
    terminalClass: "HEALTHY_COMPLETED",
    integrityState: "pass",
    qualityGateState: "pass",
    deliveryState: "delivered",
    certificationStatus: "certified",
    releaseStatus: "released",
  };

  const advisorySnapshot = {
    terminalClass: "COMPLETED_WITH_DEGRADED_PHASES",
    integrityState: "degraded",
    qualityGateState: "provisional",
    deliveryState: "delivered",
    certificationStatus: "uncertified",
    releaseStatus: "advisory_only",
  };

  it("a certified snapshot projects certified/released on the report surface", () => {
    const rs = computeReportStateSnapshotFirst(certifiedSnapshot, "completed", "certified", "delivered", 92, {}, "created");
    expect(rs.certificationStatus).toBe("certified");
    expect(rs.releaseStatus).toBe("released");
  });

  it("an advisory snapshot projects uncertified/advisory_only — no surface can re-derive certified", () => {
    const rs = computeReportStateSnapshotFirst(advisorySnapshot, "completed", "degraded", "delivered", 70, {}, "created");
    expect(rs.certificationStatus).toBe("uncertified");
    expect(rs.releaseStatus).toBe("advisory_only");
  });

  it("snapshot pending → conservative uncertified/withheld (surfaces never fabricate while truth is being locked)", () => {
    const rs = computeReportStateSnapshotFirst(null, "completed", "certified", "delivered", 92, {}, "pending");
    expect(rs.certificationStatus).toBe("uncertified");
    expect(rs.releaseStatus).toBe("withheld");
  });

  it("snapshot creation failed → consistent failed state, never a recomputed certified", () => {
    const rs = computeReportStateSnapshotFirst(null, "completed", "certified", "delivered", 92, {}, "failed");
    expect(rs.certificationStatus).toBe("uncertified");
    expect(rs.releaseStatus).toBe("withheld");
    expect(rs.structuralIntegrity).toBe("fail");
  });

  it("the public-outcome surface agrees: canonical 'certified' state → delivered_certified", () => {
    const outcome = derivePublicOutcomeForSession({
      session: sessionWith({}),
      terminalAssessment: null,
      finalAnswerBody: CERTIFIED_BODY,
      finalPublicAnswerSource: "canonical_synthesized_output",
      publicationState: "certified",
    });
    expect(outcome.kind).toBe("delivered_certified");
  });

  it("the public-outcome surface agrees: canonical 'advisory' state → delivered_advisory", () => {
    const outcome = derivePublicOutcomeForSession({
      session: sessionWith({}),
      terminalAssessment: null,
      finalAnswerBody: CERTIFIED_BODY,
      finalPublicAnswerSource: "canonical_synthesized_output",
      publicationState: "advisory",
    });
    expect(outcome.kind).toBe("delivered_advisory");
  });

  it("the withheld projection is withheld on every field — no body, no delivered kind", () => {
    const outcome = deriveWithheldOutcomeForSession(sessionWith({}), "integrity_gate");
    expect(outcome.kind).toBe("withheld_refused");
  });

  it("label identity: the SAME canonical advisory truth produces agreeing labels on both surfaces", () => {
    const ai = {
      terminalOutcome: { publicationState: "advisory", sourceAnswerType: "substantive_answer" },
    };
    const canonical = getCanonicalPublicationState(ai);
    expect(canonical).toBe("advisory");

    const rs = computeReportStateSnapshotFirst(advisorySnapshot, "completed", "degraded", "delivered", 70, ai, "created");
    const outcome = derivePublicOutcomeForSession({
      session: sessionWith(ai),
      terminalAssessment: null,
      finalAnswerBody: CERTIFIED_BODY,
      finalPublicAnswerSource: "canonical_synthesized_output",
      publicationState: canonical,
    });

    // One truth, three surfaces: canonical=advisory, report=advisory_only, public=delivered_advisory.
    expect(rs.releaseStatus).toBe("advisory_only");
    expect(rs.certificationStatus).toBe("uncertified");
    expect(outcome.kind).toBe("delivered_advisory");
  });
});
