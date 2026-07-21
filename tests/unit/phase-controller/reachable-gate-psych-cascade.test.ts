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

    // psych_1 is optional + psych-skipped → not cascade-blocked, not inapplicable,
    // in _dispatchedIds → counts in denominator AND numerator (optional skip counts).
    // psych_2 and psych_3 are cascade-blocked by the psych_1 dead end → excluded.
    expect(result.reachableDenominator).toBe(1);
    expect(result.reachableNumerator).toBe(1);
    expect(result.cascadeBlockedCount).toBe(2);
  });
});
