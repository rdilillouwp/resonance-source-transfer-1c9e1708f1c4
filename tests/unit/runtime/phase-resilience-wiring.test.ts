import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("phase resilience and task-identity wiring", () => {
  const controller = fs.readFileSync(path.resolve("server/lib/runtime/phase-controller.ts"), "utf8");

  it("continues the sealed plan after ordinary failed phases", () => {
    expect(controller).toContain('action: "phase_group_execution_failed_continuing"');
    expect(controller).toContain('schedulerAction: "continue_independent_plan"');
    expect(controller).toContain('partial_collective_synthesis_authorized');
  });

  it("uses clean-room corruption recovery with no prior generated outputs", () => {
    expect(controller).toContain("buildCleanRoomCorruptionRetryInput");
    expect(controller).toContain("priorOutputs: {}");
    expect(controller).toContain("task_identity_corruption");
  });

  it("injects immutable task identity into every normal phase prompt", () => {
    expect(controller).toContain("IMMUTABLE TASK IDENTITY — DO NOT CHANGE DOMAINS OR TASK TYPES");
    expect(controller).toContain("_sealedTaskIdentity.identityHash");
  });

  it("persists progressive accounting after failed or settled groups", () => {
    expect(controller).toContain("phase_group_failed_or_blocked");
    expect(controller).toContain("persistProgressiveCollectiveSnapshot");
  });
});
