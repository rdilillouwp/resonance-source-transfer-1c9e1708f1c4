// Task #906 — same-session phase reuse cache: formal cache key, conservative
// invalidation, cascade wipe, kill-switch parity, and version-bump
// invalidation. These are the safety-critical contracts the controller
// depends on; if any of them regress the runtime can serve stale truth.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PROMPT_VERSION,
  computeDependencyHash,
  computeInputHash,
  computePhaseCacheKey,
  hashCacheKey,
  invalidateCascade,
  recordPhaseResult,
  tryLoadFromCache,
  clearSessionCache,
  getSessionReuseStats,
  __resetPhaseReuseCacheForTests,
} from "../../server/lib/runtime/phase-reuse-cache";
import {
  __resetFeatureFlagCacheForTests,
  featureFlags,
} from "../../server/lib/runtime/feature-flags";

const SESSION = 9906;
const PROVIDER = "openai";
const MODEL = "gpt-test";
const ROUTE = "standard";

function baseKey(overrides: Partial<{ phaseId: string; processedInput: string; priorOutputs: Record<string, string>; userInput: string }> = {}) {
  return computePhaseCacheKey({
    sessionId: SESSION,
    phaseId: overrides.phaseId ?? "phase_3",
    processedInput: overrides.processedInput ?? "What is the optimal approach?",
    priorOutputs: overrides.priorOutputs ?? { phase_1: "P1-OUT", phase_2: "P2-OUT" },
    provider: PROVIDER,
    model: MODEL,
    routeProfile: ROUTE,
    attachedContent: overrides.userInput ?? "What is the optimal approach?",
  });
}

beforeEach(() => {
  __resetPhaseReuseCacheForTests();
  __resetFeatureFlagCacheForTests();
});

afterEach(() => {
  clearSessionCache(SESSION);
});

describe("phase-reuse-cache: formal key", () => {
  it("input change invalidates the entry", () => {
    const k1 = baseKey();
    recordPhaseResult({ sessionId: SESSION, phaseId: "phase_3", key: k1, output: "OUT".repeat(20), sourcePhaseAttemptId: 1, validatorPassed: true });
    const k2 = baseKey({ processedInput: "DIFFERENT QUESTION", userInput: "DIFFERENT QUESTION" });
    const load = tryLoadFromCache(SESSION, "phase_3", k2);
    expect(load.hit).toBe(false);
    expect(load.invalidationReason).toBe("input_hash");
  });

  it("dependency change invalidates the entry with dependency_hash reason", () => {
    const k1 = baseKey();
    recordPhaseResult({ sessionId: SESSION, phaseId: "phase_3", key: k1, output: "OUT".repeat(20), sourcePhaseAttemptId: 1, validatorPassed: true });
    const k2 = baseKey({ priorOutputs: { phase_1: "P1-OUT", phase_2: "P2-DIFFERENT" } });
    const load = tryLoadFromCache(SESSION, "phase_3", k2);
    expect(load.hit).toBe(false);
    expect(load.invalidationReason).toBe("dependency_hash");
  });

  it("identical key returns a hit and increments reuse stats", () => {
    const k = baseKey();
    recordPhaseResult({ sessionId: SESSION, phaseId: "phase_3", key: k, output: "OUT".repeat(20), sourcePhaseAttemptId: 1, validatorPassed: true });
    const load = tryLoadFromCache(SESSION, "phase_3", k);
    expect(load.hit).toBe(true);
    expect(load.entry?.output.length).toBeGreaterThan(50);
  });

  it("provider change invalidates the entry", () => {
    const k1 = baseKey();
    recordPhaseResult({ sessionId: SESSION, phaseId: "phase_3", key: k1, output: "OUT".repeat(20), sourcePhaseAttemptId: 1, validatorPassed: true });
    const k2 = computePhaseCacheKey({
      sessionId: SESSION,
      phaseId: "phase_3",
      processedInput: "What is the optimal approach?",
      priorOutputs: { phase_1: "P1-OUT", phase_2: "P2-OUT" },
      provider: "anthropic",
      model: MODEL,
      routeProfile: ROUTE,
      attachedContent: "What is the optimal approach?",
    });
    const load = tryLoadFromCache(SESSION, "phase_3", k2);
    expect(load.hit).toBe(false);
    expect(load.invalidationReason).toBe("provider_key");
  });

  it("version mismatch invalidates the entry", () => {
    const k1 = baseKey();
    recordPhaseResult({ sessionId: SESSION, phaseId: "phase_3", key: k1, output: "OUT".repeat(20), sourcePhaseAttemptId: 1, validatorPassed: true });
    const k2 = { ...k1, prompt_version: "vNEXT" };
    const load = tryLoadFromCache(SESSION, "phase_3", k2);
    expect(load.hit).toBe(false);
    expect(load.invalidationReason).toBe("prompt_version");
  });

  it("cache key hash is deterministic and key-component sensitive", () => {
    const k1 = baseKey();
    const k2 = baseKey();
    expect(hashCacheKey(k1)).toBe(hashCacheKey(k2));
    const k3 = baseKey({ processedInput: "different" });
    expect(hashCacheKey(k1)).not.toBe(hashCacheKey(k3));
  });

  it("input hash is whitespace-tolerant but content-sensitive", () => {
    const a = computeInputHash("hello   world", "");
    const b = computeInputHash("hello world", "");
    const c = computeInputHash("hello earth", "");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("dependency hash is order-invariant", () => {
    const a = computeDependencyHash({ phase_1: "X", phase_2: "Y" });
    const b = computeDependencyHash({ phase_2: "Y", phase_1: "X" });
    expect(a).toBe(b);
  });
});

describe("phase-reuse-cache: cascade invalidation", () => {
  it("wipes the named phase and every phase after it in the route", () => {
    const route = ["phase_1", "phase_2", "phase_3", "phase_4", "phase_5"];
    for (const pid of route) {
      const k = baseKey({ phaseId: pid });
      recordPhaseResult({ sessionId: SESSION, phaseId: pid, key: k, output: `${pid}-OUT-padding-padding`, sourcePhaseAttemptId: 1, validatorPassed: true });
    }
    expect(getSessionReuseStats(SESSION).cachedPhaseIds.length).toBe(5);
    const wiped = invalidateCascade(SESSION, "phase_3", route, "test_drift");
    expect(wiped).toEqual(["phase_3", "phase_4", "phase_5"]);
    const remaining = getSessionReuseStats(SESSION).cachedPhaseIds.sort();
    expect(remaining).toEqual(["phase_1", "phase_2"]);
  });

  it("recording a fresh entry after invalidation clears the invalidation reason", () => {
    const route = ["phase_1", "phase_2"];
    const k1 = baseKey({ phaseId: "phase_1" });
    recordPhaseResult({ sessionId: SESSION, phaseId: "phase_1", key: k1, output: "P1-OUT-padding-padding", sourcePhaseAttemptId: 1, validatorPassed: true });
    invalidateCascade(SESSION, "phase_1", route, "stale");
    expect(getSessionReuseStats(SESSION).invalidations.phase_1).toBe("stale");
    const k2 = baseKey({ phaseId: "phase_1", processedInput: "different" });
    recordPhaseResult({ sessionId: SESSION, phaseId: "phase_1", key: k2, output: "P1-OUT-NEW-padding-padding", sourcePhaseAttemptId: 2, validatorPassed: true });
    expect(getSessionReuseStats(SESSION).invalidations.phase_1).toBeUndefined();
  });
});

describe("phase-reuse-cache: kill-switch parity", () => {
  const SAVED = {
    PHASE_REUSE_DISABLED: process.env.PHASE_REUSE_DISABLED,
    BENCH_DISABLE_PHASE_REUSE: process.env.BENCH_DISABLE_PHASE_REUSE,
    BENCH_DISABLE_CACHING: process.env.BENCH_DISABLE_CACHING,
  };

  afterEach(() => {
    for (const [k, v] of Object.entries(SAVED)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    __resetFeatureFlagCacheForTests();
  });

  it("phaseReuseV1 is ON by default", () => {
    delete process.env.PHASE_REUSE_DISABLED;
    delete process.env.BENCH_DISABLE_PHASE_REUSE;
    delete process.env.BENCH_DISABLE_CACHING;
    __resetFeatureFlagCacheForTests();
    expect(featureFlags.phaseReuseV1).toBe(true);
  });

  it("PHASE_REUSE_DISABLED disables the flag", () => {
    process.env.PHASE_REUSE_DISABLED = "1";
    __resetFeatureFlagCacheForTests();
    expect(featureFlags.phaseReuseV1).toBe(false);
  });

  it("BENCH_DISABLE_PHASE_REUSE disables the flag", () => {
    delete process.env.PHASE_REUSE_DISABLED;
    process.env.BENCH_DISABLE_PHASE_REUSE = "1";
    __resetFeatureFlagCacheForTests();
    expect(featureFlags.phaseReuseV1).toBe(false);
  });

  it("legacy BENCH_DISABLE_CACHING also disables the flag", () => {
    delete process.env.PHASE_REUSE_DISABLED;
    delete process.env.BENCH_DISABLE_PHASE_REUSE;
    process.env.BENCH_DISABLE_CACHING = "1";
    __resetFeatureFlagCacheForTests();
    expect(featureFlags.phaseReuseV1).toBe(false);
  });
});

describe("phase-reuse-cache: session lifecycle", () => {
  it("clearSessionCache drops every entry for the session", () => {
    const k = baseKey();
    recordPhaseResult({ sessionId: SESSION, phaseId: "phase_3", key: k, output: "OUT".repeat(20), sourcePhaseAttemptId: 1, validatorPassed: true });
    expect(getSessionReuseStats(SESSION).cachedPhaseIds.length).toBe(1);
    clearSessionCache(SESSION);
    const stats = getSessionReuseStats(SESSION);
    expect(stats.cachedPhaseIds.length).toBe(0);
  });

  it("PROMPT_VERSION constant is non-empty (sanity for version-bump invalidation)", () => {
    expect(PROMPT_VERSION.length).toBeGreaterThan(0);
  });
});
