import { describe, expect, it } from "vitest";
import {
  buildTerminalDecisionEvidence,
  decideCanonicalPublication,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import { evaluateTerminalizationEligibility } from "../../../server/lib/runtime/terminalization-eligibility";
import {
  buildNoViableCandidateStamp,
  inferNoViableCandidate,
  isNoViableCandidateDeclared,
} from "../../../server/lib/runtime/no-viable-candidate";

describe("no-viable-candidate terminalization", () => {
  it("turns human review into a one-way withheld terminal decision", () => {
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 45242,
      userInput: "test",
      noViableCandidateDeclared: true,
      humanEvaluationRequired: true,
      synthesisAttempted: true,
      synthesisStatus: "failed",
      synthesisState: "failed",
      collectivePlanExpected: true,
      candidateInventory: [{
        artifactId: "phaseOut:phase_1",
        source: "phase_output",
        body: "x".repeat(500),
        bodyLength: 500,
        semanticClass: "substantive",
        deliveryEligible: true,
        exclusionReason: null,
        isSafetyCompatible: true,
        provenance: { test: true },
      }],
      collectivePlanExecution: {
        status: "complete",
        plannedPhaseIds: ["phase_1"],
        completedPhaseIds: ["phase_1"],
        degradedPhaseIds: [],
        failedPhaseIds: [],
        blockedPhaseIds: [],
        missingPhaseIds: [],
        intentionallyOmittedPhaseIds: [],
        completionRatio: 1,
        rerunCount: 0,
        source: "test",
        capturedAt: new Date().toISOString(),
        error: null,
      },
    });
    const decision = decideCanonicalPublication(evidence);
    expect(decision.publicationState).toBe("withheld");
    expect(decision.reasonCode).toBe("WITHHELD_EMPTY_OR_INVALID");
    expect(decision.terminalStatus).toBe("knowledge_gap");
    expect(decision.selectedArtifactId).toBeNull();
  });

  it("preserves the existing irrecoverable-synthesis blocker order", () => {
    const result = evaluateTerminalizationEligibility({
      sessionId: 1,
      reachablePlannedPhaseIds: ["phase_1"],
      terminalPhaseIds: [],
      unsettledPhaseIds: ["phase_1"],
      canonicalEligibleArtifactIds: [],
      rejectedArtifacts: [],
      synthesisRequired: true,
      synthesisState: "failed",
      providerExhausted: false,
      userCancelled: false,
      hardSafetyBlocked: false,
      noViableCandidateDeclared: true,
      humanEvaluationRequired: true,
    });
    expect(result.eligible).toBe(true);
    expect(result.reason).toContain("synthesis_failed");
  });

  it("does not let a read-time human-review signal close unsettled execution", () => {
    const result = evaluateTerminalizationEligibility({
      sessionId: 2,
      reachablePlannedPhaseIds: ["phase_1"],
      terminalPhaseIds: [],
      unsettledPhaseIds: ["phase_1"],
      canonicalEligibleArtifactIds: [],
      rejectedArtifacts: [],
      synthesisRequired: true,
      synthesisState: "not_scheduled",
      providerExhausted: false,
      userCancelled: false,
      hardSafetyBlocked: false,
      noViableCandidateDeclared: true,
      humanEvaluationRequired: true,
    });
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe("unsettled_reachable_phases");
  });

  it("infers no viable only after plan disposal and synthesis failure", () => {
    const inferred = inferNoViableCandidate({
      ai: {
        synthesisAttempted: true,
        synthesisStatus: "failed",
        synthesisFailureClass: "no_viable_candidate",
      },
      sessionStatus: "finalizing",
      synthesizedOutput: null,
      publicDecisionOutput: null,
      collectivePlanExecution: { status: "complete", missingPhaseIds: [] },
      phaseExecutions: [{ phaseId: "_synthesis", status: "failed" }],
    });
    expect(inferred.declared).toBe(true);
    expect(inferred.inferred).toBe(false);
    expect(inferred.reason).toBe("persisted_no_viable_candidate");

    const genericFailure = inferNoViableCandidate({
      ai: { synthesisAttempted: true, synthesisStatus: "failed" },
      sessionStatus: "finalizing",
      synthesizedOutput: null,
      publicDecisionOutput: null,
      collectivePlanExecution: { status: "complete", missingPhaseIds: [] },
      phaseExecutions: [{ phaseId: "_synthesis", status: "failed" }],
    });
    expect(genericFailure.inferred).toBe(false);

    const inferredFromAudit = inferNoViableCandidate({
      ai: { synthesisAttempted: true, synthesisStatus: null },
      sessionStatus: "in_progress",
      synthesizedOutput: null,
      publicDecisionOutput: null,
      collectivePlanExecution: { status: "complete", missingPhaseIds: [] },
      phaseExecutions: [],
      auditEvents: [{
        action: "synthesis_not_started_no_viable_candidates",
        details: { reasonCode: "NO_VIABLE_PHASE_CANDIDATES" },
      }],
    });
    expect(inferredFromAudit.inferred).toBe(true);
    expect(inferredFromAudit.reason).toContain("audit_declared_no_viable_candidate");

    const notYet = inferNoViableCandidate({
      ai: { synthesisAttempted: true, synthesisStatus: "running" },
      sessionStatus: "finalizing",
      synthesizedOutput: null,
      publicDecisionOutput: null,
      collectivePlanExecution: { status: "pending", missingPhaseIds: ["phase_2"] },
      phaseExecutions: [{ phaseId: "_synthesis", status: "executing" }],
    });
    expect(notYet.inferred).toBe(false);
  });

  it("recognizes the durable stamp", () => {
    expect(isNoViableCandidateDeclared(buildNoViableCandidateStamp("test"))).toBe(true);
  });
  it("does not treat an unrelated human-review flag as no-viable terminal authority", () => {
    const result = evaluateTerminalizationEligibility({
      sessionId: 3,
      reachablePlannedPhaseIds: ["phase_1"],
      terminalPhaseIds: ["phase_1"],
      unsettledPhaseIds: [],
      canonicalEligibleArtifactIds: [],
      rejectedArtifacts: [],
      synthesisRequired: true,
      synthesisState: "not_scheduled",
      providerExhausted: false,
      userCancelled: false,
      hardSafetyBlocked: false,
      noViableCandidateDeclared: false,
      humanEvaluationRequired: true,
      humanEvaluationReason: "QUALITY_REVIEW",
    });
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe("zero_eligible_artifacts_no_explicit_terminal_blocker");
  });

  it("never treats read-time arbitration metadata as terminal authority", () => {
    const result = inferNoViableCandidate({
      ai: { synthesisAttempted: false, synthesisStatus: null },
      sessionStatus: "in_progress",
      synthesizedOutput: null,
      publicDecisionOutput: null,
      collectivePlanExecution: { status: "complete", missingPhaseIds: [] },
      phaseExecutions: [],
      auditEvents: [{
        action: "synthesis_arbitration_trace",
        details: {
          synthCandidatePresent: false,
          humanEvaluationRequired: true,
          publicState: "withheld",
        },
      }],
    });
    expect(result.inferred).toBe(false);
  });

});
