import { describe, expect, it } from "vitest";
import {
  buildTerminalDecisionEvidence,
  decideCanonicalPublication,
  type CandidateInventoryEntry,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import {
  mergeProgressiveCollectiveSnapshot,
} from "../../../server/lib/runtime/release-stabilization";

const partialSynthesisBody = (() => {
  const core = [
    "## Recommendation",
    "My recommendation is to use the completed analysis while keeping the decision reversible until the failed perspective can be rerun.",
    "## Dominant obligation",
    "The dominant obligation is to protect the affected people without pretending that the incomplete collective record is fully settled.",
    "## Reversal threshold",
    "The reversal threshold is contrary verified evidence from the failed perspective; the recommendation would change if that evidence appears.",
    "## Primary risk",
    "The primary risk is treating a partial synthesis as though every planned perspective completed successfully.",
    "## Alternative",
    "The alternative is to publish this bounded advisory, identify the failed perspective, and rerun it before making an irreversible commitment.",
  ].join("\n\n");
  const filler = " This partial answer remains tied to the supplied record, distinguishes verified evidence from missing analysis, and gives a concrete review checkpoint.";
  let body = core;
  while (body.length < 900) body += filler;
  return body.slice(0, 900);
})();

const synthesisCandidate: CandidateInventoryEntry = {
  artifactId: "synthesis:partial",
  source: "synthesis",
  body: partialSynthesisBody,
  bodyLength: partialSynthesisBody.length,
  semanticClass: "substantive",
  deliveryEligible: true,
  exclusionReason: null,
  isSafetyCompatible: true,
};

describe("partial collective synthesis", () => {
  it("terminally disposes failed and blocked perspectives without calling them missing", () => {
    const snapshot = mergeProgressiveCollectiveSnapshot({
      plannedPhaseIds: ["phase_1", "phase_2", "phase_3"],
      dispositions: [
        { phaseId: "phase_1", status: "passed" },
        { phaseId: "phase_2", status: "failed" },
        { phaseId: "phase_3", status: "blocked", blockReason: "phase_2 failed" },
      ],
      source: "test",
    });
    expect(snapshot.status).toBe("partial_phase_failure");
    expect(snapshot.completedPhaseIds).toEqual(["phase_1"]);
    expect(snapshot.failedPhaseIds).toEqual(["phase_2"]);
    expect(snapshot.blockedPhaseIds).toEqual(["phase_3"]);
    expect(snapshot.missingPhaseIds).toEqual([]);
  });

  it("allows a substantive partial synthesis only as advisory", () => {
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 77,
      userInput: "Should I use the completed partial analysis before making this decision?",
      candidateInventory: [synthesisCandidate],
      collectivePlanExpected: true,
      partialCollectiveSynthesis: true,
      collectivePlanExecution: {
        status: "partial_phase_failure",
        planVersion: "collective-phase-plan-v1",
        plannedPhaseIds: ["phase_1", "phase_2"],
        completedPhaseIds: ["phase_1"],
        degradedPhaseIds: [],
        failedPhaseIds: ["phase_2"],
        blockedPhaseIds: [],
        missingPhaseIds: [],
        intentionallyOmittedPhaseIds: [],
        rawPhasePassedEventCount: 1,
        rerunCount: 0,
        completionRatio: 0.5,
        source: "test",
        capturedAt: new Date(0).toISOString(),
        error: null,
      },
    }));
    expect(decision.publicationState).toBe("advisory");
    expect(decision.selectedArtifactSource).toBe("synthesis");
  });
});
