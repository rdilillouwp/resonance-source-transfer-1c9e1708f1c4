import { describe, expect, it } from "vitest";
import { detectPhaseCorruption } from "../../../server/lib/runtime/corruption-detector";

describe("task/domain corruption detection", () => {
  it("does not treat ordinary technical instrumentation language as music corruption", () => {
    const result = detectPhaseCorruption(
      "phase_5",
      "Add application instrumentation and database metrics before comparing the two architectures.",
      "Compare relational and document-oriented databases.",
      "diagnostic_software_architecture",
    );
    expect(result.corrupted).toBe(false);
  });

  it("does detect affirmative music-analysis content in a database task", () => {
    const result = detectPhaseCorruption(
      "phase_5",
      "Musical instrumentation: guitar, bass, and drums. The vocal delivery is restrained.",
      "Compare relational and document-oriented databases.",
      "diagnostic_software_architecture",
    );
    expect(result.corrupted).toBe(true);
    expect(result.reasons.some((reason) => reason.category === "task")).toBe(true);
  });
});
