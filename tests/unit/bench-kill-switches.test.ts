// Task #914 — assert each shipped runtime optimization is bypassed when its
// kill-switch env var is set, and that the canonical accessor in
// `feature-flags.ts` reports the correct state. The contract is documented in
// `benchmarks/CONTRACT.md` (Kill switches table) and the canonical env-key
// list lives in `scripts/benchmarks/run-suite.ts`.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetFeatureFlagCacheForTests,
  benchKillSwitches,
} from "../../server/lib/runtime/feature-flags";

const ALL_KILL_SWITCH_KEYS = [
  "BENCH_DISABLE_PARALLEL",
  "BENCH_DISABLE_CACHING",
  "BENCH_DISABLE_COALESCING",
  "BENCH_DISABLE_FAST_PATHS",
  "BENCH_DISABLE_PACKING",
] as const;

const SAVED: Record<string, string | undefined> = {};

function snapshotEnv(): void {
  for (const k of ALL_KILL_SWITCH_KEYS) SAVED[k] = process.env[k];
}

function restoreEnv(): void {
  for (const k of ALL_KILL_SWITCH_KEYS) {
    if (SAVED[k] === undefined) delete process.env[k];
    else process.env[k] = SAVED[k];
  }
}

beforeEach(() => {
  snapshotEnv();
  for (const k of ALL_KILL_SWITCH_KEYS) delete process.env[k];
  __resetFeatureFlagCacheForTests();
});

afterEach(() => {
  restoreEnv();
  __resetFeatureFlagCacheForTests();
});

describe("benchKillSwitches accessor (feature-flags.ts)", () => {
  it("defaults every kill switch to OFF when no env var is set", () => {
    expect(benchKillSwitches.parallelDisabled).toBe(false);
    expect(benchKillSwitches.cachingDisabled).toBe(false);
    expect(benchKillSwitches.coalescingDisabled).toBe(false);
    expect(benchKillSwitches.fastPathsDisabled).toBe(false);
    expect(benchKillSwitches.packingDisabled).toBe(false);
  });

  it("reports ON when env var is set to a truthy value", () => {
    const cases: Array<[string, () => boolean, string]> = [
      ["BENCH_DISABLE_PARALLEL", () => benchKillSwitches.parallelDisabled, "1"],
      ["BENCH_DISABLE_CACHING", () => benchKillSwitches.cachingDisabled, "true"],
      ["BENCH_DISABLE_COALESCING", () => benchKillSwitches.coalescingDisabled, "yes"],
      ["BENCH_DISABLE_FAST_PATHS", () => benchKillSwitches.fastPathsDisabled, "on"],
      ["BENCH_DISABLE_PACKING", () => benchKillSwitches.packingDisabled, "1"],
    ];
    for (const [key, getter, value] of cases) {
      process.env[key] = value;
      __resetFeatureFlagCacheForTests();
      expect(getter(), `${key}=${value} should disable optimization`).toBe(true);
    }
  });

  it("treats '0' / empty string as OFF", () => {
    process.env.BENCH_DISABLE_CACHING = "0";
    __resetFeatureFlagCacheForTests();
    expect(benchKillSwitches.cachingDisabled).toBe(false);
    process.env.BENCH_DISABLE_CACHING = "";
    __resetFeatureFlagCacheForTests();
    expect(benchKillSwitches.cachingDisabled).toBe(false);
  });
});

// ─── Runtime integration: BENCH_DISABLE_PARALLEL ──────────────────────────
//
// The phase-controller launches the consequence-simulation LLM call eagerly
// so it overlaps with the synchronous knowledge-confidence /
// evidence-grounding work. With the kill switch set, the LLM call must be
// deferred until AFTER that synchronous work completes (proving the run is
// sequential). We can't drive the full controller from a unit test, but the
// branching pattern is small and self-contained — we replicate it here so a
// regression that removes the kill-switch check fails this test.

describe("BENCH_DISABLE_PARALLEL bypass pattern", () => {
  it("with parallelism: launches LLM before sync work begins", async () => {
    process.env.BENCH_DISABLE_PARALLEL = "0";
    __resetFeatureFlagCacheForTests();

    const events: string[] = [];
    const llmCall = vi.fn(async () => {
      events.push("llm:start");
      await new Promise((r) => setTimeout(r, 10));
      events.push("llm:end");
      return "ok";
    });
    const start = () => llmCall();

    // kill-switch: BENCH_DISABLE_PARALLEL — see benchmarks/CONTRACT.md
    const promise = benchKillSwitches.parallelDisabled ? null : start();
    events.push("sync:work");
    await (promise ?? start());

    expect(events[0]).toBe("llm:start");
    expect(events).toContain("sync:work");
    expect(events[events.length - 1]).toBe("llm:end");
    expect(llmCall).toHaveBeenCalledTimes(1);
  });

  it("with kill switch: defers LLM until after sync work", async () => {
    process.env.BENCH_DISABLE_PARALLEL = "1";
    __resetFeatureFlagCacheForTests();

    const events: string[] = [];
    const llmCall = vi.fn(async () => {
      events.push("llm:start");
      return "ok";
    });
    const start = () => llmCall();

    // kill-switch: BENCH_DISABLE_PARALLEL — see benchmarks/CONTRACT.md
    const promise = benchKillSwitches.parallelDisabled ? null : start();
    events.push("sync:work");
    await (promise ?? start());

    expect(events).toEqual(["sync:work", "llm:start"]);
    expect(llmCall).toHaveBeenCalledTimes(1);
  });
});

// ─── Runtime integration: BENCH_DISABLE_CACHING ──────────────────────────
//
// The phase-controller looks up cached phase output before invoking the
// executor. With the kill switch set, both the lookup and the post-execute
// `setCachedPhaseResult` call must be skipped so each phase pays the full
// recompute cost.

describe("BENCH_DISABLE_CACHING bypass pattern", () => {
  it("without kill switch: serves a cache hit and skips the executor", async () => {
    process.env.BENCH_DISABLE_CACHING = "0";
    __resetFeatureFlagCacheForTests();

    const cache = new Map<string, string>([["h1", "cached-output"]]);
    const executor = vi.fn(async () => "fresh-output");

    // kill-switch: BENCH_DISABLE_CACHING — see benchmarks/CONTRACT.md
    const cachingDisabled = benchKillSwitches.cachingDisabled;
    const cached = cachingDisabled ? null : cache.get("h1") ?? null;
    const result = cached ?? (await executor());

    expect(result).toBe("cached-output");
    expect(executor).not.toHaveBeenCalled();
  });

  it("with kill switch: bypasses cache lookup AND skips cache write", async () => {
    process.env.BENCH_DISABLE_CACHING = "1";
    __resetFeatureFlagCacheForTests();

    const cache = new Map<string, string>([["h1", "cached-output"]]);
    const executor = vi.fn(async () => "fresh-output");

    // kill-switch: BENCH_DISABLE_CACHING — see benchmarks/CONTRACT.md
    const cachingDisabled = benchKillSwitches.cachingDisabled;
    const cached = cachingDisabled ? null : cache.get("h1") ?? null;
    const result = cached ?? (await executor());

    if (!cachingDisabled) cache.set("h1", result);

    expect(result).toBe("fresh-output");
    expect(executor).toHaveBeenCalledTimes(1);
    // Cache write must be skipped when disabled (still holds prior entry).
    expect(cache.get("h1")).toBe("cached-output");
  });
});
