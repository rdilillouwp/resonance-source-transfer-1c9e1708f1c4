/**
 * GC-3 — Route Family Exhaustiveness Behavioral Contract
 *
 * Every route family that can be locked by the execution governor MUST resolve
 * to a non-"general" SharpeningRouteFamily. If any known route family resolves
 * to "general", all quality enforcement (decisive recommendation, dominant
 * driver, insight signal, evidence-to-change-view) is silently disabled —
 * producing unsharpened output indistinguishable from a plain LLM completion.
 *
 * Run: npx vitest run --config vitest.golden-cases.config.ts
 *      npm test -- --testPathPattern=golden-cases
 */

import { describe, it, expect, vi } from "vitest";
import { resolveRouteFamily } from "../../server/lib/runtime/final-language-sharpening";

// Route families that are INTENTIONALLY mapped to "general".
// Empty: no known route family should silently receive general enforcement.
const DESIGNATED_GENERAL: string[] = [];

describe("GC-3 — route family exhaustiveness: known families must not resolve to 'general'", () => {
  // ── Decision-route families ─────────────────────────────────────────────

  it("decision-route families all resolve to a named non-'general' enforcement profile", () => {
    const DECISION_FAMILIES = [
      "decision_ethics_tradeoff",
      "decision",
      "comparative_analysis",
      "comparative_analysis_structured",
      "diagnostic_software",
      "diagnostic_software_architecture",
    ];
    for (const family of DECISION_FAMILIES) {
      if (DESIGNATED_GENERAL.includes(family)) continue;
      const result = resolveRouteFamily(family);
      expect(
        result,
        `Decision-route family "${family}" resolved to "general" — ` +
        `this silently disables all quality enforcement for this route.`,
      ).not.toBe("general");
    }
  });

  // ── Advisory / personal route families ──────────────────────────────────

  it("personal advisory route families resolve to 'personal_advisory' enforcement profile", () => {
    const ADVISORY_FAMILIES = [
      "personal_advisory_reflection",
      "personal_advisory",
    ];
    for (const family of ADVISORY_FAMILIES) {
      if (DESIGNATED_GENERAL.includes(family)) continue;
      const result = resolveRouteFamily(family);
      expect(
        result,
        `Advisory family "${family}" resolved to "general" — ` +
        `this silently disables all quality enforcement for this route.`,
      ).not.toBe("general");
      expect(result).toBe("personal_advisory");
    }
  });

  // ── Research / evidence route families ──────────────────────────────────

  it("research and factual route families resolve to 'structured_uncertainty' enforcement profile", () => {
    const RESEARCH_FAMILIES = [
      "research_analysis",
      "research_analysis_evidence",
      "factual_retrieval",
      "factual_retrieval_grounded",
      "structured_uncertainty",
      "structured_uncertainty_resolution",
    ];
    for (const family of RESEARCH_FAMILIES) {
      if (DESIGNATED_GENERAL.includes(family)) continue;
      const result = resolveRouteFamily(family);
      expect(
        result,
        `Research family "${family}" resolved to "general" — ` +
        `this silently disables evidence-to-change-view enforcement.`,
      ).not.toBe("general");
      expect(result).toBe("structured_uncertainty");
    }
  });

  // ── Philosophical / creative route families ──────────────────────────────

  it("philosophical and creative route families resolve to 'philosophical' enforcement profile", () => {
    const PHILOSOPHICAL_FAMILIES = [
      "philosophical",
      "symbolic_creative",
      "symbolic_creative_platform",
      "symbolic_creative_output",
      "creative_platform",
    ];
    for (const family of PHILOSOPHICAL_FAMILIES) {
      if (DESIGNATED_GENERAL.includes(family)) continue;
      const result = resolveRouteFamily(family);
      expect(
        result,
        `Philosophical/creative family "${family}" resolved to "general" — ` +
        `this silently disables strongest-distinction enforcement.`,
      ).not.toBe("general");
      expect(result).toBe("philosophical");
    }
  });

  // ── Ethics tradeoff family ───────────────────────────────────────────────

  it("ethics tradeoff family resolves to 'ethics_tradeoff' enforcement profile", () => {
    const result = resolveRouteFamily("decision_ethics_tradeoff");
    expect(result).toBe("ethics_tradeoff");
  });

  // ── Unknown family: logged warning, non-throwing graceful fallback ───────

  it("unknown route families log a warning and do not throw (graceful fallback to 'general')", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const result = resolveRouteFamily("__unknown_future_route_family__");
      expect(
        result,
        "Unknown families must return 'general' as a non-throwing fallback",
      ).toBe("general");
      expect(
        warnSpy,
        "Unknown families must produce a [FINAL-LANGUAGE-SHARPENING] warning",
      ).toHaveBeenCalledWith(expect.stringContaining("[FINAL-LANGUAGE-SHARPENING]"));
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("null and undefined inputs return 'general' without warning (not unknown families)", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(resolveRouteFamily(null)).toBe("general");
      expect(resolveRouteFamily(undefined)).toBe("general");
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});
