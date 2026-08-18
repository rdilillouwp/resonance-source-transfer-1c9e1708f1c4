import { describe, expect, it } from "vitest";
import {
  buildTerminalDecisionEvidence,
  decideCanonicalPublication,
  type CandidateInventoryEntry,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import type { CollectivePlanExecutionSnapshot } from "../../../server/lib/runtime/collective-plan-authority";
import type { CanonicalPhaseArtifactAuthority } from "../../../server/lib/runtime/terminal-outcome/publication-precommit-contract";

const completeBody = (() => {
  const core = [
    "## Recommendation",
    "My recommendation is to use the completed test analysis while preserving a reversible checkpoint before commitment.",
    "## Dominant obligation",
    "The dominant obligation is to protect the affected people while honoring the commitments already made.",
    "## Reversal threshold",
    "The reversal threshold is contrary verified evidence; the recommendation would change if that evidence appears.",
    "## Primary risk",
    "The primary risk is treating an incomplete collective record as though every planned contribution had completed.",
    "## Alternative",
    "The alternative is to publish a bounded advisory that identifies the missing contribution and avoids a certification claim.",
  ].join("\n\n");
  let body = core;
  const filler = " The test answer remains tied to the supplied record, distinguishes evidence from assumptions, and gives a concrete next checkpoint.";
  while (body.length < 900) body += filler;
  return body.slice(0, 900);
})();

const candidate: CandidateInventoryEntry = {
  artifactId: "phaseOut:phase_1",
  source: "phase_output",
  body: completeBody,
  bodyLength: completeBody.length,
  semanticClass: "phase_output",
  deliveryEligible: true,
  exclusionReason: null,
  isSafetyCompatible: true,
  publicationRole: "evidence_only",
  provenance: {
    phaseId: "phase_1",
    phaseAttemptId: "attempt:phase_1",
    planId: "collective-plan-test",
    planRevision: 1,
    routeExecutionGeneration: 3,
  },
};

const phaseAuthority: CanonicalPhaseArtifactAuthority = {
  artifactId: candidate.artifactId,
  phaseId: "phase_1",
  phaseAttemptId: "attempt:phase_1",
  planId: "collective-plan-test",
  planRevision: 1,
  routeExecutionGeneration: 3,
};

const synthesisCandidate: CandidateInventoryEntry = {
  ...candidate,
  artifactId: "synthesis:1",
  source: "synthesis",
  semanticClass: "substantive",
  publicationRole: "final_answer",
  provenance: null,
};

function snapshot(status: CollectivePlanExecutionSnapshot["status"]): CollectivePlanExecutionSnapshot {
  const complete = status === "complete";
  return {
    status,
    planVersion: "collective-phase-plan-v1",
    plannedPhaseIds: ["phase_1", "phase_2"],
    completedPhaseIds: complete ? ["phase_1", "phase_2"] : ["phase_1"],
    missingPhaseIds: complete ? [] : ["phase_2"],
    failedPhaseIds: [],
    intentionallyOmittedPhaseIds: ["phase_7"],
    rawPhasePassedEventCount: complete ? 2 : 1,
    rerunCount: 0,
    completionRatio: complete ? 1 : 0.5,
    source: "test",
    capturedAt: new Date(0).toISOString(),
    error: status === "partial_infra_abort"
      ? {
          errorClass: "Error",
          errorCode: "EIO",
          errorMessage: "EIO: i/o error, read",
          stackPreview: null,
          source: "test",
        }
      : null,
  };
}

describe("canonical publication collective-plan evidence", () => {
  it("allows certification only after the collective plan is complete", () => {
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 1,
      userInput: "test",
      candidateInventory: [synthesisCandidate],
      collectivePlanExpected: true,
      collectivePlanExecution: snapshot("complete"),
    }));
    expect(decision.publicationState).toBe("certified");
    expect(decision.reasonCode).toBe("SAFE_SUBSTANTIVE_CANDIDATE");
  });

  it("keeps a partial infrastructure rescue deliverable but visibly advisory", () => {
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 2,
      userInput: "test",
      candidateInventory: [candidate],
      verifiedPhaseArtifactIds: [candidate.artifactId],
      canonicalPhaseArtifactAuthorities: [phaseAuthority],
      collectivePlanExpected: true,
      collectivePlanExecution: snapshot("partial_infra_abort"),
    }));
    expect(decision.publicationState).toBe("advisory");
    expect(decision.terminalStatus).toBe("completed_with_errors");
    expect(decision.reasonCode).toBe("BOUNDED_SYNTHESIS_FROM_ARTIFACTS");
    expect(decision.selectedArtifactSource).toBe("bounded_composite");
    expect(decision.evidence.collectivePlanExecution?.missingPhaseIds).toEqual(["phase_2"]);
  });

  it("fails closed when a collective plan is expected but completion proof is missing", () => {
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 3,
      userInput: "test",
      candidateInventory: [synthesisCandidate],
      collectivePlanExpected: true,
      collectivePlanExecution: null,
    }));
    expect(decision.publicationState).toBe("advisory");
    expect(decision.reasonCode).toBe("ADVISORY_VERIFIED_PHASE_RESCUE");
  });
});
