import { describe, expect, it } from "vitest";
import { buildValidatedCognitiveFindingsFromCanonicalDispositions } from "../../../server/lib/runtime/validated-cognitive-findings";

function disposition(details: unknown, disposition = "passed") {
  return {
    id: 1,
    sessionId: 1,
    planId: "plan-1",
    planRevision: 1,
    routeExecutionGeneration: 1,
    phaseId: "phase_9",
    phaseExecutionId: 7,
    attemptId: "attempt-1",
    attemptOrdinal: 1,
    disposition,
    isCanonical: true,
    source: "test",
    reason: null,
    details,
    recordedAt: new Date(),
    supersededAt: null,
  } as any;
}

describe("validated cognitive findings", () => {
  it("normalizes valid canonical assessments into a stable obligation carrier", () => {
    const findings = buildValidatedCognitiveFindingsFromCanonicalDispositions([
      disposition({
        cognitiveAssessment: {
          status: "available",
          dimensions: [{
            dimension: "evidence",
            applicability: "applicable",
            materiality: "high",
            rationale: "Evidence is incomplete and must be described as uncertain.",
            evidence: ["source-gap"],
            requestedPhaseIds: ["phase_9b"],
          }],
        },
      }),
    ]);
    expect(findings?.findings).toHaveLength(1);
    expect(findings?.obligations[0]?.id).toBe("cognitive_disclosure:phase_9:evidence");
    expect(findings?.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  });

  it("does not treat malformed, unavailable, skipped, or noncanonical ledger data as findings", () => {
    expect(buildValidatedCognitiveFindingsFromCanonicalDispositions([
      disposition({ cognitiveAssessment: "bad" }),
      disposition({ cognitiveAssessment: { status: "unavailable", reasonCode: "PHASE_TIMEOUT", dimensions: [] } }),
      { ...disposition({}), disposition: "skipped" },
      { ...disposition({}), isCanonical: false },
    ])).toBeNull();
  });
});