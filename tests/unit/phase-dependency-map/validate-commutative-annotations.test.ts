import { describe, expect, it } from "vitest";
import {
  PHASE_DEPENDENCY_MAP,
  validateCommutativeAnnotations,
  type PhaseDependency,
} from "../../../server/lib/runtime/phase-dependency-map";

describe("validateCommutativeAnnotations", () => {
  it("accepts the production map", () => {
    expect(() => validateCommutativeAnnotations()).not.toThrow();
  });

  it("rejects asymmetric annotations", () => {
    const map: Record<string, PhaseDependency> = {
      A: { reads: ["user.input"], writes: ["psych.intake"], commutativeWith: ["B"] },
      B: { reads: ["user.input"], writes: ["psych.symbolic"] },
    };
    expect(() => validateCommutativeAnnotations(map)).toThrow(/Asymmetric/);
  });

  it("rejects data conflicts", () => {
    const map: Record<string, PhaseDependency> = {
      A: { reads: ["user.input"], writes: ["psych.intake"], commutativeWith: ["B"] },
      B: { reads: ["psych.intake"], writes: ["psych.symbolic"], commutativeWith: ["A"] },
    };
    expect(() => validateCommutativeAnnotations(map)).toThrow(/conflict/i);
  });
});
