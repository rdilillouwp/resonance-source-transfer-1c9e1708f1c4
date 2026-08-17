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

  it("does not let generated phase prose self-authorize optional additions to a sealed collective plan", () => {
    const input = "Explain why my database migration is deadlocking.";
    const planned = buildCollectivePhasePlan({ input });
    expect(planned.phaseIds).not.toContain("phase_7");
    expect(planned.phaseIds).not.toContain("phase_8");
    expect(planned.phaseIds).not.toContain("phase_12");

    const completed = new Set([planned.phaseIds[0]]);
    const adaptation = evaluateRouteAdaptation(
      planned.phaseIds[0],
      "Write a report for our platform using a persuasive brand tone and public-facing distribution plan.",
      planned.phaseIds,
      completed,
      "standard",
      { originalInput: input, collectivePlanApplied: true },
    );

    expect(adaptation.removed).toEqual([]);
    expect(adaptation.added).toEqual([]);
    const result = applyRouteAdaptation(planned.phaseIds, adaptation, completed);
    expect(result).toEqual(planned.phaseIds);
  });

  it("still allows legacy/non-collective adaptation to discover newly material optional phases", () => {
    const input = "Explain why my database migration is deadlocking.";
    const planned = buildCollectivePhasePlan({ input });
    const adaptation = evaluateRouteAdaptation(
      planned.phaseIds[0],
      "Write a report for our platform using a persuasive brand tone and public-facing distribution plan.",
      planned.phaseIds,
      new Set([planned.phaseIds[0]]),
      "standard",
      { originalInput: input, collectivePlanApplied: false },
    );

    expect(adaptation.added).toEqual(expect.arrayContaining(["phase_7", "phase_8", "phase_12"]));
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
