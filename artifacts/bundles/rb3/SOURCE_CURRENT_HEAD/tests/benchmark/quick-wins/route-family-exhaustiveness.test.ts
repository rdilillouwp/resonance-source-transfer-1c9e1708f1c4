/**
 * Regression test — L-3: resolveRouteFamily exhaustiveness.
 *
 * Verifies that:
 * 1. Unknown route families produce a logged warning and return "general"
 *    (do NOT throw, do NOT silently degrade without logging).
 * 2. All known route families resolve to a non-"general" enforcement profile
 *    (no silent quality-gate bypass for mapped families).
 *
 * Run: npm test -- --testPathPattern=route-family-exhaustiveness
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { resolveRouteFamily } from "../../../server/lib/runtime/final-language-sharpening";

describe("resolveRouteFamily — L-3 exhaustiveness contract", () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  // ── Unknown family: warns, does not throw, returns "general" ─────────────

  it("returns 'general' for an unregistered route family (does not throw)", () => {
    const result = resolveRouteFamily("totally_unknown_route_xyz_9999");
    expect(result).toBe("general");
  });

  it("logs a [FINAL-LANGUAGE-SHARPENING] warning for an unregistered route family", () => {
    resolveRouteFamily("totally_unknown_route_xyz_9999");
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("[FINAL-LANGUAGE-SHARPENING]"),
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("totally_unknown_route_xyz_9999"),
    );
  });

  it("does NOT warn for null input (null is not an unknown route family)", () => {
    resolveRouteFamily(null);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("does NOT warn for undefined input", () => {
    resolveRouteFamily(undefined);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  // ── Known families: all resolve to non-"general" ─────────────────────────

  const KNOWN_ROUTE_FAMILIES: Array<{ family: string; expectedFamily: string }> = [
    // Decision-route families
    { family: "decision_ethics_tradeoff", expectedFamily: "ethics_tradeoff" },
    { family: "decision",                 expectedFamily: "decision" },
    { family: "comparative_analysis",     expectedFamily: "decision" },
    { family: "diagnostic_software",      expectedFamily: "decision" },
    // Advisory / personal families
    { family: "personal_advisory_reflection", expectedFamily: "personal_advisory" },
    { family: "personal_advisory",            expectedFamily: "personal_advisory" },
    // Research / evidence families
    { family: "research_analysis",       expectedFamily: "structured_uncertainty" },
    { family: "factual_retrieval",       expectedFamily: "structured_uncertainty" },
    { family: "structured_uncertainty",  expectedFamily: "structured_uncertainty" },
    // Philosophical / creative families
    { family: "philosophical",    expectedFamily: "philosophical" },
    { family: "symbolic_creative", expectedFamily: "philosophical" },
    { family: "creative_platform", expectedFamily: "philosophical" },
  ];

  for (const { family, expectedFamily } of KNOWN_ROUTE_FAMILIES) {
    it(`"${family}" resolves to "${expectedFamily}" (not "general")`, () => {
      const result = resolveRouteFamily(family);
      expect(
        result,
        `Route family "${family}" resolved to "${result}" but expected "${expectedFamily}". ` +
        `This means quality enforcement is silently disabled for this route.`,
      ).toBe(expectedFamily);
      // Must not warn — this is a known, registered family.
      expect(warnSpy).not.toHaveBeenCalled();
    });
  }

  // ── Variant families (suffix extensions) resolve correctly ───────────────

  it("comparative_analysis_structured includes comparative_analysis pattern → maps to 'decision'", () => {
    expect(resolveRouteFamily("comparative_analysis_structured")).toBe("decision");
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("factual_retrieval_grounded includes factual_retrieval pattern → maps to 'structured_uncertainty'", () => {
    expect(resolveRouteFamily("factual_retrieval_grounded")).toBe("structured_uncertainty");
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("research_analysis_evidence includes research_analysis pattern → maps to 'structured_uncertainty'", () => {
    expect(resolveRouteFamily("research_analysis_evidence")).toBe("structured_uncertainty");
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("diagnostic_software_architecture includes diagnostic_software pattern → maps to 'decision'", () => {
    expect(resolveRouteFamily("diagnostic_software_architecture")).toBe("decision");
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("symbolic_creative_platform includes symbolic_creative pattern → maps to 'philosophical'", () => {
    expect(resolveRouteFamily("symbolic_creative_platform")).toBe("philosophical");
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("structured_uncertainty_resolution includes structured_uncertainty pattern → maps to 'structured_uncertainty'", () => {
    expect(resolveRouteFamily("structured_uncertainty_resolution")).toBe("structured_uncertainty");
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
