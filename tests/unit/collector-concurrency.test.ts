import { describe, expect, it } from "vitest";
import { resolveCollectorConcurrency } from "../../scripts/benchmarks/competitive/collector-concurrency";

describe("resolveCollectorConcurrency", () => {
  it("honors an explicit serial override even with a pool of invite codes", () => {
    expect(resolveCollectorConcurrency("1", 3)).toBe(1);
  });

  it("uses the invite-code pool size only when no override was supplied", () => {
    expect(resolveCollectorConcurrency(undefined, 3)).toBe(3);
    expect(resolveCollectorConcurrency(undefined, 1)).toBe(1);
    expect(resolveCollectorConcurrency(undefined, 0)).toBe(1);
  });

  it("rejects zero, negative, fractional, and malformed values", () => {
    for (const value of ["0", "-1", "1.5", "abc", "", " 0 "]) {
      expect(() => resolveCollectorConcurrency(value, 3)).toThrow(/positive integer/);
    }
  });
});
