import { describe, expect, it } from "vitest";
import { computeParallelGroups } from "../../../server/lib/runtime/phase-dependency-map";

describe("parallel dispatch prerequisite bound", () => {
  it("never groups a phase with its transitive prerequisite", () => {
    const prerequisites = new Map<string, readonly string[]>([
      ["psych_6", ["psych_5"]],
      ["psych_7", ["psych_6"]],
    ]);
    const groups = computeParallelGroups(["psych_5", "psych_6", "psych_7"], prerequisites);
    expect(groups).toEqual([["psych_5"], ["psych_6"], ["psych_7"]]);
  });
});
