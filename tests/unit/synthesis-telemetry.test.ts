/**
 * C-1 / L-3 Regression Tests — Console Telemetry Refactor
 *
 * C-1: SynthesisTelemetry objects are per-call and independent; global
 *      console.log identity is never mutated by the synthesis pipeline.
 *
 * L-3: resolveRouteFamily warns and falls back for unknown route families
 *      (BUG-012 fail-open regression guard).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createSynthesisTelemetry,
  type SynthesisTelemetry,
} from "../../server/lib/runtime/final-answer-synthesizer";
import { resolveRouteFamily } from "../../server/lib/runtime/final-language-sharpening";

// ─── C-1: SynthesisTelemetry isolation ────────────────────────────────────────

describe("C-1 — SynthesisTelemetry independence", () => {
  it("createSynthesisTelemetry() returns a fresh object on every call", () => {
    const a = createSynthesisTelemetry();
    const b = createSynthesisTelemetry();

    expect(a).not.toBe(b);
  });

  it("initial telemetry flags are all false", () => {
    const t = createSynthesisTelemetry();

    expect(t.completionTriggered).toBe(false);
    expect(t.completionAccepted).toBe(false);
    expect(t.overexpansionTriggered).toBe(false);
  });

  it("mutating one telemetry object does not affect a concurrently created one", () => {
    const a = createSynthesisTelemetry();
    const b = createSynthesisTelemetry();

    a.completionTriggered = true;
    a.overexpansionTriggered = true;

    expect(b.completionTriggered).toBe(false);
    expect(b.overexpansionTriggered).toBe(false);
  });

  it("two telemetry objects can accumulate independent state simultaneously", () => {
    const results: SynthesisTelemetry[] = Array.from({ length: 10 }, () =>
      createSynthesisTelemetry(),
    );

    results.forEach((t, i) => {
      if (i % 2 === 0) t.completionTriggered = true;
      if (i % 3 === 0) t.completionAccepted = true;
    });

    results.forEach((t, i) => {
      expect(t.completionTriggered).toBe(i % 2 === 0);
      expect(t.completionAccepted).toBe(i % 3 === 0);
      expect(t.overexpansionTriggered).toBe(false);
    });
  });
});

// ─── C-1: console.log identity guard ──────────────────────────────────────────

describe("C-1 — console.log identity invariant", () => {
  let originalLog: typeof console.log;

  beforeEach(() => {
    originalLog = console.log;
  });

  afterEach(() => {
    console.log = originalLog;
  });

  it("importing final-answer-synthesizer does not mutate console.log", async () => {
    const logBefore = console.log;

    await import("../../server/lib/runtime/final-answer-synthesizer");

    expect(console.log).toBe(logBefore);
  });

  it("console.log identity is stable across two concurrent createSynthesisTelemetry calls", () => {
    const logRef = console.log;

    const [t1, t2] = [createSynthesisTelemetry(), createSynthesisTelemetry()];

    t1.completionTriggered = true;
    t2.overexpansionTriggered = true;

    expect(console.log).toBe(logRef);
  });
});

// ─── L-3: resolveRouteFamily unknown-family throw guard ──────────────────────

describe("L-3 — resolveRouteFamily warns for unknown route families", () => {
  const knownFamilies = [
    "personal_advisory_reflection",
    "decision_ethics_tradeoff",
    "decision_practical_tradeoff",
    "decision_binary_choice",
    "decision_recommendation",
    "decision_sequential_planning",
    "decision_binary",
    "philosophical_open",
    "research_analysis",
    "factual_retrieval",
    "structured_uncertainty_analysis",
  ] as const;

  it.each(knownFamilies)(
    "does not throw for known family: %s",
    (family) => {
      expect(() => resolveRouteFamily(family)).not.toThrow();
    },
  );

  const unknownFamilies = [
    "not_a_real_family",
    "GENERAL",
    "personal",
    "advisory",
    "synthesis",
    "route_general",
    "general",
  ];

  it.each(unknownFamilies)(
    "warns and falls back for unknown family: '%s'",
    (family) => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      expect(resolveRouteFamily(family)).toBe("general");
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(family));
      warnSpy.mockRestore();
    },
  );

  it("warning for unknown family contains the unknown value", () => {
    const bad = "completely_unknown_route_xyz";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(resolveRouteFamily(bad)).toBe("general");
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(bad));
    warnSpy.mockRestore();
  });

  it("null/undefined route profile resolves without throwing (falls back to 'general')", () => {
    expect(() => resolveRouteFamily(null)).not.toThrow();
    expect(() => resolveRouteFamily(undefined)).not.toThrow();
    expect(() => resolveRouteFamily()).not.toThrow();
  });
});
