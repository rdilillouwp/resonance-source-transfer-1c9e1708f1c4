import { describe, expect, it } from "vitest";
import {
  assertCollectiveCanaryComplete,
  parseCollectiveCanaryAccounting,
} from "../../../scripts/readiness/collective-plan-accounting";

describe("readiness collective-plan accounting", () => {
  const completePayload = {
    phaseRoute: ["phase_1", "phase_2", "ethics_phase_1"],
    lockedRouteFamily: "decision_ethics_tradeoff",
    collectivePhasePlan: {
      phaseIds: ["phase_1", "phase_2", "ethics_phase_1"],
      decisions: [{ phaseId: "phase_7", included: false, source: "not_material" }],
    },
    collectivePlanExecution: {
      status: "complete",
      completedPhaseIds: ["phase_1", "phase_2", "ethics_phase_1"],
      degradedPhaseIds: ["phase_2"],
      missingPhaseIds: [],
      failedPhaseIds: [],
      rawPhasePassedEventCount: 5,
      rerunCount: 2,
    },
    phaseAccounting: {
      rawPhasePassedEventCount: 5,
      distinctCompletedPhaseIds: ["phase_1", "phase_2", "ethics_phase_1"],
      semanticRerunCount: 2,
    },
  };

  it("reports distinct phases separately from rerun pass events", () => {
    const parsed = parseCollectiveCanaryAccounting(completePayload);
    expect(parsed.rawPhasePassedEventCount).toBe(5);
    expect(parsed.completedPhaseIds).toHaveLength(3);
    expect(parsed.degradedPhaseIds).toEqual(["phase_2"]);
    expect(parsed.semanticRerunCount).toBe(2);
    expect(parsed.intentionallyOmittedPhaseIds).toEqual(["phase_7"]);
    expect(parsed.complete).toBe(true);
    expect(() => assertCollectiveCanaryComplete(parsed)).not.toThrow();
  });

  it("fails closed when a plan exists but the completion snapshot is absent", () => {
    const { collectivePlanExecution: _ignored, ...withoutExecution } = completePayload;
    const parsed = parseCollectiveCanaryAccounting(withoutExecution);
    expect(parsed.completionProofPresent).toBe(false);
    expect(parsed.complete).toBe(false);
    expect(() => assertCollectiveCanaryComplete(parsed)).toThrow("no trustworthy completion proof");
  });

  it("rejects a deliverable rescue when the collective plan is partial", () => {
    const parsed = parseCollectiveCanaryAccounting({
      ...completePayload,
      collectivePlanExecution: {
        status: "partial_infra_abort",
        completedPhaseIds: ["phase_1"],
        missingPhaseIds: ["phase_2", "ethics_phase_1"],
        failedPhaseIds: [],
      },
    });
    expect(parsed.complete).toBe(false);
    expect(() => assertCollectiveCanaryComplete(parsed)).toThrow("Collective plan did not complete");
  });

  it("rejects route drift even when every route phase emitted a pass event", () => {
    const parsed = parseCollectiveCanaryAccounting({
      ...completePayload,
      phaseRoute: ["phase_1", "phase_7", "phase_2", "ethics_phase_1"],
    });
    expect(parsed.routeMatchesPlan).toBe(false);
    expect(() => assertCollectiveCanaryComplete(parsed)).toThrow("differs from collective plan");
  });
  it("ignores legacy internal synthesis markers when comparing the route to the plan", () => {
    const parsed = parseCollectiveCanaryAccounting({
      ...completePayload,
      phaseRoute: ["phase_1", "phase_2", "ethics_phase_1", "_synthesis"],
    });
    expect(parsed.phaseRoute).toEqual(["phase_1", "phase_2", "ethics_phase_1"]);
    expect(parsed.routeMatchesPlan).toBe(true);
    expect(parsed.complete).toBe(true);
  });

});
