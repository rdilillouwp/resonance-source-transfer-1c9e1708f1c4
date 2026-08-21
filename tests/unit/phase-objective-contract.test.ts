import { describe, expect, it } from "vitest";
import {
  buildPhaseObjectiveContract,
  renderPhaseObjectiveContract,
} from "../../server/lib/runtime/phase-objective-contract";
import type { PhaseDefinition } from "../../server/lib/runtime/types";

const phase: PhaseDefinition = {
  id: "phase_7",
  name: "Observation",
  order: 7,
  description: "Observe the supplied material.",
  requiredInputs: [],
  requiredOutputs: [],
  requiredHeadings: [],
  forbiddenPatterns: [],
  repassTriggers: [],
  retryLimit: 1,
  retryStrategy: "repair_only",
  moduleType: "cognition",
  moduleOwner: "model",
  retryPolicy: { maxAttempts: 1, strategy: "repair_only" },
  hardlockTriggers: [],
  validators: [],
  nextPhaseIds: [],
  phaseFamily: "literal_observation",
};

describe("phase objective contract", () => {
  it("keeps the original objective authoritative without copying user content into the system contract", () => {
    const prompt = renderPhaseObjectiveContract(
      buildPhaseObjectiveContract(phase, "Launch a bakery in Austin", null),
    );

    expect(prompt).toContain("original user request is the objective");
    expect(prompt).toContain("method guidance only");
    expect(prompt).toContain("literal_observation");
    expect(prompt).not.toContain("Launch a bakery in Austin");
  });
});