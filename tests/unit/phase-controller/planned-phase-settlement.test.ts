import { describe, expect, it } from "vitest";
import { findOrphanedPlannedPhaseIds } from "../../../server/lib/runtime/phase-controller";
import type { PlannedPhase } from "../../../server/lib/runtime/types";

const phases: PlannedPhase[] = [
  { phaseId: "phase_1", eligibility: "required", prerequisitePhaseIds: [], exclusionReason: null },
  { phaseId: "phase_2", eligibility: "required", prerequisitePhaseIds: ["phase_1"], exclusionReason: null },
];

describe("planned phase settlement", () => {
  it("reports an undisposed phase so synthesis is deferred", () => {
    expect(findOrphanedPlannedPhaseIds(phases, [{ action: "phase_passed", details: { phaseId: "phase_1" } }])).toEqual(["phase_2"]);
  });
  it("accepts a typed dependency-blocked disposition", () => {
    expect(findOrphanedPlannedPhaseIds(phases, [
      { action: "phase_passed", details: { phaseId: "phase_1" } },
      { action: "phase_completion_signal", details: { phaseId: "phase_2", status: "BLOCKED", dependencyViolation: true } },
    ])).toEqual([]);
  });
  it("requires an auditable amendment for removed planned work", () => {
    expect(findOrphanedPlannedPhaseIds(phases, [
      { action: "phase_skipped_psych_irrelevant", details: { phaseId: "phase_1" } },
    ])).toEqual(["phase_2"]);
    expect(findOrphanedPlannedPhaseIds(phases, [
      { action: "phase_skipped_psych_irrelevant", details: { phaseId: "phase_1" } },
      { action: "phase_plan_amended", details: { removedPhaseIds: ["phase_2"] } },
    ])).toEqual([]);
  });
});
