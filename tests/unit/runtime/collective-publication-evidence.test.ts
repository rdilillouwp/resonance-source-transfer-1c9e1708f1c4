import { describe, expect, it } from "vitest";
import {
  buildTerminalDecisionEvidence,
  decideCanonicalPublication,
  type CandidateInventoryEntry,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import type { CollectivePlanExecutionSnapshot } from "../../../server/lib/runtime/collective-plan-authority";

const candidate: CandidateInventoryEntry = {
  artifactId: "phaseOut:phase_1",
  source: "phase_output",
  body: "A".repeat(600),
  bodyLength: 600,
  semanticClass: "substantive",
  deliveryEligible: true,
  exclusionReason: null,
  isSafetyCompatible: true,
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
      candidateInventory: [{ ...candidate, artifactId: "synthesis:1", source: "synthesis" }],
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
      collectivePlanExpected: true,
      collectivePlanExecution: snapshot("partial_infra_abort"),
    }));
    expect(decision.publicationState).toBe("advisory");
    expect(decision.terminalStatus).toBe("completed_with_errors");
    expect(decision.reasonCode).toBe("ADVISORY_VERIFIED_PHASE_RESCUE");
    expect(decision.evidence.collectivePlanExecution?.missingPhaseIds).toEqual(["phase_2"]);
  });

  it("fails closed when a collective plan is expected but completion proof is missing", () => {
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 3,
      userInput: "test",
      candidateInventory: [candidate],
      collectivePlanExpected: true,
      collectivePlanExecution: null,
    }));
    expect(decision.publicationState).toBe("advisory");
    expect(decision.reasonCode).toBe("ADVISORY_VERIFIED_PHASE_RESCUE");
  });
});
