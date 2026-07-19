import { describe, expect, it } from "vitest";
import { computeReachableGateCounts } from "../../../server/lib/runtime/phase-controller";
import type { PlannedPhase } from "../../../server/lib/runtime/types";

describe("reachable gate psych cascade", () => {
  it("prunes every descendant of a runtime psych skip", () => {
    const phaseEligibility: PlannedPhase[] = [
      { phaseId: "psych_1", eligibility: "optional", prerequisitePhaseIds: [], exclusionReason: null },
      { phaseId: "psych_2", eligibility: "optional", prerequisitePhaseIds: ["psych_1"], exclusionReason: null },
      { phaseId: "psych_3", eligibility: "optional", prerequisitePhaseIds: ["psych_2"], exclusionReason: null },
    ];
    const result = computeReachableGateCounts({
      phaseEligibility,
      executedLogs: [{ action: "phase_skipped_psych_irrelevant", details: { phaseId: "psych_1" } }],
      oldNumerator: 1,
      oldDenominator: 3,
      flagOn: true,
    });

    expect(result.reachableDenominator).toBe(0);
    expect(result.reachableNumerator).toBe(0);
    expect(result.cascadeBlockedCount).toBe(2);
  });
});
