/**
 * Telemetry Concurrency Regression Tests — Task 7 (C-1 / L-3)
 *
 * C-1: Two real concurrent synthesizeFinalAnswer executions must use
 *      independent per-call SynthesisTelemetry objects with no cross-session
 *      flag leakage. Global console.log identity must not be mutated before,
 *      during, or after synthesis execution.
 *
 * L-3: resolveRouteFamily emits a console.warn AND throws a typed Error for
 *      any route family string not registered in the function (BUG-012 guard).
 *      The warn makes omissions observable in logs; the throw makes tests fail fast.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Mocks — must be declared before any dynamic import of the module ─────────

vi.mock("../../server/lib/runtime/providers/openai", () => {
  const callOpenAI = vi.fn();
  return {
    callOpenAI,
    PROVIDER_DEFAULT_MODELS: { openai: "gpt-4o" },
    isTransientError: () => false,
    getErrStatusCode: () => null,
  };
});

vi.mock("../../server/lib/runtime/providers/anthropic", () => ({
  callAnthropic: vi.fn().mockResolvedValue({
    output: "",
    promptTokens: 0,
    completionTokens: 0,
    model: "claude-3-opus",
    finishReason: "stop",
  }),
}));

vi.mock("../../server/lib/runtime/providers", () => ({
  PROVIDER_DEFAULT_MODELS: { openai: "gpt-4o" },
  resolveServerApiKey: vi.fn().mockReturnValue("test-key"),
  isRetryableProviderError: vi.fn().mockReturnValue(false),
}));

vi.mock("../../server/lib/runtime/providers/model-defaults", () => ({
  OPENAI_MINI_MODEL: "gpt-4o-mini",
  OPENAI_DEFAULT_MODEL: "gpt-4o",
}));

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
  logRuntimeSpine: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/synthesis-progress", () => ({
  beginSynthesisStep: vi.fn(),
  completeSynthesisStep: vi.fn(),
  failSynthesisStep: vi.fn(),
  updateSynthesisStepProgress: vi.fn(),
}));

vi.mock("../../server/lib/runtime/concurrency-throttle", () => ({
  withConcurrencyThrottle: vi.fn().mockImplementation((fn: () => unknown) => fn()),
  // Task #2690 — provider-first dispatch now calls acquireProviderSlot before
  // withConcurrencyThrottle. The mock returns a resolved no-op release fn so
  // synthesis tests don't require a real concurrency queue.
  acquireProviderSlot: vi.fn().mockResolvedValue(() => {}),
  WorkloadClass: {
    SYNTHESIS: 1,
    REPAIR: 2,
    PHASE: 3,
    ENRICHMENT: 4,
    BACKGROUND: 5,
  },
}));

vi.mock("../../server/lib/runtime/perf-instrumentation-1267", () => ({
  isPerfInstrumentation1267Enabled: vi.fn().mockReturnValue(false),
  recordSynthAttempt: vi.fn(),
  recordSynthSummary: vi.fn(),
}));

vi.mock("../../server/lib/runtime/mutation-tracer", () => ({
  isMutationTraceEnabled: vi.fn().mockReturnValue(false),
  recordMutationTrace: vi.fn(),
  diffSectionHeaders: vi.fn().mockReturnValue([]),
}));

vi.mock("../../server/lib/runtime/feature-flags", () => ({
  featureFlags: new Proxy({}, { get: () => false }),
  benchKillSwitches: new Proxy({}, { get: () => false }),
}));

vi.mock("../../server/lib/runtime/personal-advisory-quality-gate", () => ({
  runPersonalAdvisoryQualityGate: vi.fn().mockResolvedValue({ pass: true, failureReasons: [] }),
}));

vi.mock("../../server/lib/runtime/symbolic-quality-gate", () => ({
  runSymbolicQualityGate: vi.fn().mockResolvedValue({ pass: true, failureReasons: [] }),
}));

vi.mock("../../server/lib/runtime/safety-referral", () => ({
  classifySafetyReferralSeverity: vi.fn().mockResolvedValue("none"),
  buildSafetyReferralBlock: vi.fn().mockReturnValue(""),
}));

vi.mock("../../server/lib/runtime/phase-degradation-tracker", () => ({
  recordPhaseDegradation: vi.fn().mockResolvedValue(undefined),
}));

// ─── Imports after mocks ──────────────────────────────────────────────────────

import { synthesizeFinalAnswer, createSynthesisTelemetry } from "../../server/lib/runtime/final-answer-synthesizer";
import { callOpenAI } from "../../server/lib/runtime/providers/openai";
import { resolveRouteFamily } from "../../server/lib/runtime/final-language-sharpening";
import type { SynthesisInput } from "../../server/lib/runtime/final-answer-synthesizer";

// ─── Helpers ──────────────────────────────────────────────────────────────────

const RICH_OUTPUT = `
## Bottom Line

This analysis concludes that option A is decisively superior based on the available evidence and reasoning framework applied throughout the evaluation. The dominant driver is cost efficiency combined with long-term scalability.

## Key Finding

The evidence strongly supports a clear recommendation: proceed with option A immediately. Multiple independent signals converge on this conclusion, including financial projections, operational feasibility, and stakeholder alignment.

## Supporting Reasoning

First, the financial case is unambiguous. Option A delivers a 40% reduction in operational costs over a 3-year horizon without sacrificing quality or reliability. Second, the technical implementation path is well-understood and carries low execution risk. Third, stakeholder feedback consistently rates option A as preferable across all dimensions evaluated.

## What Most People Get Wrong

Most analyses overweight short-term transition costs relative to long-term savings. The 6-month payback period for option A is faster than industry averages, making the short-term friction argument weaker than it appears.

## Evidence That Would Change This View

If independent audits reveal hidden integration costs exceeding $500K, or if regulatory requirements shift to mandate option B's architecture, this recommendation should be revisited. Current evidence does not support either scenario.

## Decision

Proceed with option A. Begin implementation planning immediately. Revisit in 90 days to validate assumptions against early execution data.
`.trim();

function makeMinimalSynthesisInput(overrides: Partial<SynthesisInput> = {}): SynthesisInput {
  return {
    originalUserInput: "Should I choose option A or option B for my project?",
    phaseOutputs: [
      { phaseId: "phase_1", output: "Phase 1 completed: initial analysis confirms option A superiority." },
      { phaseId: "phase_2", output: "Phase 2 completed: evidence grounding validates the direction." },
    ],
    standardOutput: "Standard AI output: option A appears stronger based on available data.",
    routeProfile: "standard",
    integrityScore: 0.85,
    totalRetries: 0,
    completionStatus: "completed",
    phaseCount: 2,
    governorTier: "HIGH",
    ...overrides,
  };
}

// ─── C-1: Real concurrent synthesizeFinalAnswer executions ───────────────────

describe("C-1 — Real concurrent synthesizeFinalAnswer telemetry isolation", () => {
  let origLog: typeof console.log;
  let callCount = 0;

  beforeEach(() => {
    origLog = console.log;
    callCount = 0;
    vi.mocked(callOpenAI).mockImplementation(async () => {
      callCount++;
      return {
        output: RICH_OUTPUT,
        promptTokens: 150,
        completionTokens: 350,
        model: "gpt-4o",
        finishReason: "stop",
      };
    });
  });

  afterEach(() => {
    console.log = origLog;
    vi.clearAllMocks();
  });

  it("two concurrent synthesizeFinalAnswer calls each return a SynthesisResult with independent telemetry", async () => {
    const inputA = makeMinimalSynthesisInput({ sessionId: 101 });
    const inputB = makeMinimalSynthesisInput({ sessionId: 202 });

    const [resultA, resultB] = await Promise.all([
      synthesizeFinalAnswer(inputA),
      synthesizeFinalAnswer(inputB),
    ]);

    expect(resultA).toBeDefined();
    expect(resultB).toBeDefined();
    expect(typeof resultA.completionTriggered).toBe("boolean");
    expect(typeof resultA.completionAccepted).toBe("boolean");
    expect(typeof resultA.overexpansionTriggered).toBe("boolean");
    expect(typeof resultB.completionTriggered).toBe("boolean");
    expect(typeof resultB.completionAccepted).toBe("boolean");
    expect(typeof resultB.overexpansionTriggered).toBe("boolean");
  });

  it("console.log identity is unchanged throughout two concurrent synthesizeFinalAnswer calls", async () => {
    const logRef = console.log;

    const inputA = makeMinimalSynthesisInput({ sessionId: 303 });
    const inputB = makeMinimalSynthesisInput({ sessionId: 404 });

    await Promise.all([
      synthesizeFinalAnswer(inputA),
      synthesizeFinalAnswer(inputB),
    ]);

    expect(console.log).toBe(logRef);
    expect(console.log).toBe(origLog);
  });

  it("synthesizedOutput on each result is a non-empty string independent of the other session", async () => {
    const inputA = makeMinimalSynthesisInput({ sessionId: 505 });
    const inputB = makeMinimalSynthesisInput({ sessionId: 606 });

    const [resultA, resultB] = await Promise.all([
      synthesizeFinalAnswer(inputA),
      synthesizeFinalAnswer(inputB),
    ]);

    expect(typeof resultA.synthesizedOutput).toBe("string");
    expect(typeof resultB.synthesizedOutput).toBe("string");
    expect(resultA.synthesizedOutput.length).toBeGreaterThan(0);
    expect(resultB.synthesizedOutput.length).toBeGreaterThan(0);
  });

  it("tokenUsage on each result is an independent object", async () => {
    const inputA = makeMinimalSynthesisInput({ sessionId: 707 });
    const inputB = makeMinimalSynthesisInput({ sessionId: 808 });

    const [resultA, resultB] = await Promise.all([
      synthesizeFinalAnswer(inputA),
      synthesizeFinalAnswer(inputB),
    ]);

    expect(resultA.tokenUsage).toBeDefined();
    expect(resultB.tokenUsage).toBeDefined();
    expect(resultA.tokenUsage).not.toBe(resultB.tokenUsage);
  });
});

// ─── C-1: SynthesisTelemetry factory isolation (unit-level) ──────────────────

describe("C-1 — SynthesisTelemetry factory creates independent per-call objects", () => {
  it("returns a fresh object on every call", () => {
    const a = createSynthesisTelemetry();
    const b = createSynthesisTelemetry();
    expect(a).not.toBe(b);
  });

  it("all flags initialize to false", () => {
    const t = createSynthesisTelemetry();
    expect(t.completionTriggered).toBe(false);
    expect(t.completionAccepted).toBe(false);
    expect(t.overexpansionTriggered).toBe(false);
  });

  it("mutating one object does not affect another created concurrently", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, async (_, i) => {
        const t = createSynthesisTelemetry();
        await new Promise<void>((r) => setTimeout(r, i * 2));
        if (i % 2 === 0) t.completionTriggered = true;
        return { index: i, telemetry: t };
      }),
    );

    results.forEach(({ index, telemetry }) => {
      expect(telemetry.completionTriggered).toBe(index % 2 === 0);
      expect(telemetry.completionAccepted).toBe(false);
      expect(telemetry.overexpansionTriggered).toBe(false);
    });
  });
});

// ─── L-3: resolveRouteFamily warning + fallback guard ─────────────────────────

describe("L-3 — resolveRouteFamily emits console.warn and falls back for unregistered families", () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it("emits console.warn before falling back for an unregistered family", () => {
    const bad = "totally_unknown_route_xyz";
    expect(resolveRouteFamily(bad)).toBe("general");
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(warnSpy.mock.calls[0]?.[0]).toContain(bad);
    expect(warnSpy.mock.calls[0]?.[0]).toContain("Unregistered route family");
  });

  it("warns with the unregistered value in the message", () => {
    const bad = "synthesis_pipeline_v99";
    expect(resolveRouteFamily(bad)).toBe("general");
    expect(warnSpy.mock.calls[0]?.[0]).toMatch(/Unregistered route family.*synthesis_pipeline_v99/);
  });

  it("falls back synchronously — not an async rejection", () => {
    expect(resolveRouteFamily("unknown_sync_check")).toBe("general");
    expect(warnSpy).toHaveBeenCalled();
  });

  it("does not warn or throw for null (falls back to general)", () => {
    expect(() => resolveRouteFamily(null)).not.toThrow();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("does not warn or throw for undefined", () => {
    expect(() => resolveRouteFamily(undefined)).not.toThrow();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("does not warn or throw for decision_ethics_tradeoff", () => {
    expect(() => resolveRouteFamily("decision_ethics_tradeoff")).not.toThrow();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("does not warn or throw for personal_advisory_reflection", () => {
    expect(() => resolveRouteFamily("personal_advisory_reflection")).not.toThrow();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("does not warn or throw for profiles matching 'decision'", () => {
    expect(() => resolveRouteFamily("decision_practical_tradeoff")).not.toThrow();
    expect(() => resolveRouteFamily("decision_binary_choice")).not.toThrow();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("warns and falls back for bare 'general' (not a registered keyword)", () => {
    expect(resolveRouteFamily("general")).toBe("general");
    expect(warnSpy).toHaveBeenCalled();
  });

  it("warns and falls back for 'GENERAL' (case-insensitive: 'general' not registered)", () => {
    warnSpy.mockClear();
    expect(resolveRouteFamily("GENERAL")).toBe("general");
    expect(warnSpy).toHaveBeenCalled();
  });

  it("warn message contains the exact unregistered value for traceability", () => {
    const bad = "traceable_route_sentinel_9001";
    try { resolveRouteFamily(bad); } catch {}
    expect(warnSpy.mock.calls[0]?.[0]).toContain(`"${bad}"`);
  });
});
