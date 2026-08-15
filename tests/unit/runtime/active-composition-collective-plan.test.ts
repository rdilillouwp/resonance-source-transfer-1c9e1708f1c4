import { describe, expect, it } from "vitest";
import { readActiveCompositionView } from "../../../server/lib/runtime/decision-route-authority";

describe("active composition view reads the exact collective plan", () => {
  it("derives represented families from collective phase IDs, including ethics and psychology", () => {
    const view = readActiveCompositionView({
      collectivePhasePlan: {
        primaryRouteFamily: "personal_advisory_reflection",
        phaseIds: ["phase_1", "phase_12", "ethics_phase_1", "psych_1", "phase_19", "phase_24"],
      },
    });

    expect(view).not.toBeNull();
    expect(view?.primary).toBe("personal_advisory_reflection");
    expect(view?.activePhaseFamilies.has("decision")).toBe(true);
    expect(view?.activePhaseFamilies.has("symbolic_interpretation")).toBe(true);
    expect(view?.activePhaseFamilies.has("psychological")).toBe(true);
    expect(view?.activePhaseFamilies.has("packaging")).toBe(true);
    expect(view?.isComposite).toBe(true);
  });
});
