import { describe, expect, it } from "vitest";
import {
  applyRouteAdaptation,
  evaluateRouteAdaptation,
} from "../../../server/lib/runtime/route-detection";
import { buildCollectivePhasePlan } from "../../../server/lib/runtime/collective-phase-plan";

describe("collective route adaptation", () => {
  it("never applies requested phase removals", () => {
    const current = ["phase_1", "phase_2", "phase_9b", "phase_19", "phase_24"];
    const adapted = applyRouteAdaptation(
      current,
      { added: ["phase_13"], removed: ["phase_2", "phase_9b"], reasons: ["test"] },
      new Set(["phase_1"]),
    );

    expect(adapted).toContain("phase_2");
    expect(adapted).toContain("phase_9b");
    expect(adapted).toContain("phase_13");
  });

  it("runtime evidence may add newly material perspectives but cannot remove the sealed plan", () => {
    const input = "Explain why my database migration is deadlocking.";
    const planned = buildCollectivePhasePlan({ input });
    const completed = new Set([planned.phaseIds[0]]);
    const adaptation = evaluateRouteAdaptation(
      planned.phaseIds[0],
      "The deployment also faces an unresolved privacy compliance risk and ambiguous legal obligations.",
      planned.phaseIds,
      completed,
      "standard",
      { originalInput: input, collectivePlanApplied: true },
    );

    expect(adaptation.removed).toEqual([]);
    const result = applyRouteAdaptation(planned.phaseIds, adaptation, completed);
    for (const phaseId of planned.phaseIds) expect(result).toContain(phaseId);
    expect(result).toContain("phase_4");
  });

  it("keeps closing phases at the tail after additions", () => {
    const current = ["phase_1", "phase_9b", "phase_19", "phase_20", "phase_24"];
    const result = applyRouteAdaptation(
      current,
      { added: ["phase_4", "phase_13"], removed: [], reasons: [] },
      new Set(["phase_1"]),
    );

    expect(result.indexOf("phase_4")).toBeLessThan(result.indexOf("phase_19"));
    expect(result.indexOf("phase_13")).toBeLessThan(result.indexOf("phase_19"));
    expect(result.at(-1)).toBe("phase_24");
  });
});
