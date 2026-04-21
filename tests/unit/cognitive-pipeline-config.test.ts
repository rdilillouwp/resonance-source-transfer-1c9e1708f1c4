// Task #902 — unit tests for the per-phase cognitive-pipeline toggle.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isCognitivePipelineEnabledForPhase } from "../../server/lib/runtime/cognitive-pipeline-config";
import { __resetFeatureFlagCacheForTests } from "../../server/lib/runtime/feature-flags";

describe("cognitive-pipeline-config", () => {
  const originalEnv = process.env.BENCH_DISABLE_PER_PHASE_COGNITIVE;

  beforeEach(() => {
    delete process.env.BENCH_DISABLE_PER_PHASE_COGNITIVE;
    __resetFeatureFlagCacheForTests();
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.BENCH_DISABLE_PER_PHASE_COGNITIVE;
    } else {
      process.env.BENCH_DISABLE_PER_PHASE_COGNITIVE = originalEnv;
    }
    __resetFeatureFlagCacheForTests();
  });

  it("defaults every phase to enabled (behavior-preserving)", () => {
    for (const id of ["phase_1", "phase_2", "phase_15b", "phase_unknown"]) {
      expect(isCognitivePipelineEnabledForPhase(id)).toBe(true);
    }
  });

  it("kill switch forces enabled regardless of any future override", () => {
    process.env.BENCH_DISABLE_PER_PHASE_COGNITIVE = "1";
    __resetFeatureFlagCacheForTests();
    expect(isCognitivePipelineEnabledForPhase("phase_anything")).toBe(true);
  });
});
