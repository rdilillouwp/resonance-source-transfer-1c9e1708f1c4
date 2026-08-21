import { describe, expect, it } from "vitest";
import { reconcilePhaseRouteToCollectivePlan } from "../../../server/lib/runtime/collective-plan-authority";

describe("sealed collective plan route authority", () => {
  it("restores the exact sealed membership and ordering instead of adding specialist phases", () => {
    const plan = {
      phaseIds: ["phase_1", "phase_12", "ethics_phase_1", "psych_1", "phase_19", "phase_24"],
      decisions: [],
    } as never;
    const reconciled = reconcilePhaseRouteToCollectivePlan(
      ["phase_1", "phase_12", "ethics_phase_1", "phase_19", "phase_24", "psych_2"],
      plan,
    );

    expect(reconciled.phaseIds).toEqual([
      "phase_1", "phase_12", "ethics_phase_1", "psych_1", "phase_19", "phase_24",
    ]);
    expect(reconciled.addedByAuthority).toEqual(["psych_1"]);
    expect(reconciled.removedByAuthority).toEqual(["psych_2"]);
    expect(reconciled.drifted).toBe(true);
  });
});
