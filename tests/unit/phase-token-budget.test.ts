// Task #902 — unit tests for the per-phase token budget module.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  getPhaseMaxTokenBudget,
  getContinuationTokenBudget,
  __test_only,
} from "../../server/lib/runtime/phase-token-budget";
import { __resetFeatureFlagCacheForTests } from "../../server/lib/runtime/feature-flags";

describe("phase-token-budget", () => {
  const originalEnv = process.env.BENCH_DISABLE_DYNAMIC_TOKENS;

  beforeEach(() => {
    delete process.env.BENCH_DISABLE_DYNAMIC_TOKENS;
    __resetFeatureFlagCacheForTests();
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.BENCH_DISABLE_DYNAMIC_TOKENS;
    } else {
      process.env.BENCH_DISABLE_DYNAMIC_TOKENS = originalEnv;
    }
    __resetFeatureFlagCacheForTests();
  });

  it("returns the per-phase override when one is registered", () => {
    expect(getPhaseMaxTokenBudget("phase_1")).toBe(
      __test_only.PHASE_TOKEN_OVERRIDES.phase_1,
    );
    expect(getPhaseMaxTokenBudget("phase_15b")).toBe(
      __test_only.PHASE_TOKEN_OVERRIDES.phase_15b,
    );
  });

  it("falls back to the conservative default for unknown phases", () => {
    expect(getPhaseMaxTokenBudget("phase_unknown_xyz")).toBe(
      __test_only.DEFAULT_MAIN_TOKENS,
    );
  });

  it("BENCH_DISABLE_DYNAMIC_TOKENS reverts to the legacy 25 000 reservation", () => {
    process.env.BENCH_DISABLE_DYNAMIC_TOKENS = "1";
    __resetFeatureFlagCacheForTests();
    expect(getPhaseMaxTokenBudget("phase_1")).toBe(
      __test_only.LEGACY_MAIN_TOKENS,
    );
    expect(getPhaseMaxTokenBudget("phase_unknown_xyz")).toBe(
      __test_only.LEGACY_MAIN_TOKENS,
    );
  });

  it("continuation budget shrinks toward the floor as headroom is consumed", () => {
    const ceiling = getPhaseMaxTokenBudget("phase_1");
    const fresh = getContinuationTokenBudget("phase_1", 0);
    const consumed = getContinuationTokenBudget("phase_1", ceiling - 1_000);
    const overshot = getContinuationTokenBudget("phase_1", ceiling + 5_000);
    expect(fresh).toBeGreaterThan(0);
    expect(fresh).toBeLessThanOrEqual(__test_only.DEFAULT_CONTINUATION_TOKENS);
    expect(consumed).toBeGreaterThanOrEqual(2_000);
    expect(overshot).toBe(2_000);
  });

  it("kill switch reverts continuation to legacy 16 000", () => {
    process.env.BENCH_DISABLE_DYNAMIC_TOKENS = "1";
    __resetFeatureFlagCacheForTests();
    expect(getContinuationTokenBudget("phase_1", 0)).toBe(
      __test_only.LEGACY_CONTINUATION_TOKENS,
    );
    expect(getContinuationTokenBudget("phase_1", 24_000)).toBe(
      __test_only.LEGACY_CONTINUATION_TOKENS,
    );
  });
});
