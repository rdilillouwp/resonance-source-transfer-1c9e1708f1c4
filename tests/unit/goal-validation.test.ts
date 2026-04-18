import { describe, it, expect } from "vitest";
import { classifyGoal } from "../../server/lib/runtime/goal-validation-engine";

describe("Goal Validation Engine", () => {
  describe("INCOMPLETE inputs must not classify as VALID", () => {
    it('"help" classifies as INCOMPLETE', () => {
      const result = classifyGoal("help");
      expect(result.classification).not.toBe("VALID");
      expect(result.classification).toBe("INCOMPLETE");
    });

    it('"do the thing" classifies as INCOMPLETE', () => {
      const result = classifyGoal("do the thing");
      expect(result.classification).not.toBe("VALID");
      expect(result.classification).toBe("INCOMPLETE");
    });

    it('"make this better" classifies as non-VALID', () => {
      const result = classifyGoal("make this better");
      expect(result.classification).not.toBe("VALID");
    });

    it('"write something powerful" classifies as non-VALID', () => {
      const result = classifyGoal("write something powerful");
      expect(result.classification).not.toBe("VALID");
    });
  });

  describe("Legitimate inputs classify as VALID", () => {
    it('"analyze contradictions in this belief system about personal growth" classifies as VALID', () => {
      const result = classifyGoal("analyze contradictions in this belief system about personal growth");
      expect(result.classification).toBe("VALID");
    });
  });
});
