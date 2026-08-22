import { describe, expect, it } from "vitest";
import {
  applyRouteAdaptation,
  evaluateRouteAdaptation,
} from "../../../server/lib/runtime/route-detection";
import { buildCollectivePhasePlan } from "../../../server/lib/runtime/collective-phase-plan";
import { ETHICS_PHASE_SEQUENCE } from "../../../server/lib/runtime/ethics-phase-graph";
import { PSYCH_PHASE_SEQUENCE } from "../../../server/lib/runtime/psych-phase-graph";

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

  it("does not let incidental generated prose self-authorize prompt-only optional phases", () => {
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

  it("lets passed-phase evidence add the ethics overlay despite a conflicting output-contract label", () => {
    const input = "Explain why my database migration is deadlocking.";
    const planned = buildCollectivePhasePlan({ input });
    expect(planned.decisionOverlayApplied).toBe(false);

    const adaptation = evaluateRouteAdaptation(
      planned.phaseIds[0],
      "The evidence reveals an ethical trade-off: preventing customer harm conflicts with the operator's contractual obligation.",
      planned.phaseIds,
      new Set([planned.phaseIds[0]]),
      "standard",
      {
        originalInput: input,
        collectivePlanApplied: true,
        lockedRouteFamily: "diagnostic_software_architecture",
        runtimeMateriality: {
          requests: [{
            dimension: "decision",
            phaseIds: [...ETHICS_PHASE_SEQUENCE],
            evidenceIds: ["phase_1:decision:1"],
          }],
        },
      },
    );

    expect(adaptation.removed).toEqual([]);
    expect(adaptation.added).toEqual([...ETHICS_PHASE_SEQUENCE]);
    expect(adaptation.added).not.toContain("phase_7");
    expect(adaptation.added).not.toContain("phase_8");
    expect(adaptation.added).not.toContain("phase_12");
  });

  it("lets passed-phase evidence add the music-psych overlay after initial planning", () => {
    const input = "Analyze the structure and imagery in these song lyrics.";
    const planned = buildCollectivePhasePlan({ input });
    expect(planned.psychologicalOverlayApplied).toBe(false);

    const adaptation = evaluateRouteAdaptation(
      planned.phaseIds[0],
      "The song evidence reveals recurring attachment anxiety and trauma-linked identity patterns in the listener's playlist.",
      planned.phaseIds,
      new Set([planned.phaseIds[0]]),
      "standard",
      {
        originalInput: input,
        collectivePlanApplied: true,
        runtimeMateriality: {
          requests: [{
            dimension: "psychological",
            phaseIds: [...PSYCH_PHASE_SEQUENCE],
            evidenceIds: ["phase_1:psychological:1"],
          }],
        },
      },
    );

    expect(adaptation.removed).toEqual([]);
    expect(adaptation.added).toEqual([...PSYCH_PHASE_SEQUENCE]);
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
