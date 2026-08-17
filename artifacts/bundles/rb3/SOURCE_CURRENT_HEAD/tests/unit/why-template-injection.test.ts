/**
 * Task #1696 — Unit tests for containsTemplateInjection.
 *
 * Verifies that WHY_BANNED_TEMPLATE_PHRASES correctly detects verbatim
 * fragments from buildDomainAwareWhyTemplate in LLM WHY output, preventing
 * template-contaminated copy from being passed through as genuine LLM reasoning.
 */

import { describe, it, expect } from "vitest";

// Access via the _test export bundle
import { _test } from "../../server/lib/runtime/decision-serializers";

const { containsTemplateInjection } = _test;

describe("containsTemplateInjection — Task #1696 banned template phrase detection", () => {
  describe("career/general template phrases", () => {
    it("detects 'this decision has a timing dimension that matters'", () => {
      const why = "This decision has a timing dimension that matters. Delay compresses options.";
      expect(containsTemplateInjection(why)).toBe(true);
    });

    it("detects 'delay compresses the available options'", () => {
      const why = "Delay compresses the available options and raises costs.";
      expect(containsTemplateInjection(why)).toBe(true);
    });

    it("detects 'acting wrong is recoverable; acting too late'", () => {
      const why = "Acting wrong is recoverable; acting too late often is not.";
      expect(containsTemplateInjection(why)).toBe(true);
    });

    it("detects 'acting wrong is recoverable; running out of time' (startup template)", () => {
      const why = "Acting wrong is recoverable; running out of time often is not.";
      expect(containsTemplateInjection(why)).toBe(true);
    });

    it("detects 'that asymmetry drives this call'", () => {
      const why = "The asymmetry between recoverable and unrecoverable outcomes drives this call. That asymmetry drives this call.";
      expect(containsTemplateInjection(why)).toBe(true);
    });

    it("detects 'is the deciding variable in this call'", () => {
      const why = "Cash runway is the deciding variable in this call. Options narrow in 90 days.";
      expect(containsTemplateInjection(why)).toBe(true);
    });

    it("detects 'options that exist today may not exist in 90 days' (startup template)", () => {
      const why = "Options that exist today may not exist in 90 days. Act now.";
      expect(containsTemplateInjection(why)).toBe(true);
    });

    it("detects 'the current path addresses it before alternatives narrow' (startup template)", () => {
      const why = "The current path addresses it before alternatives narrow.";
      expect(containsTemplateInjection(why)).toBe(true);
    });
  });

  describe("domain-specific template phrases", () => {
    it("detects grief template phrase", () => {
      const why = "Grief doesn't move on schedule, and what you're feeling doesn't need to be explained.";
      expect(containsTemplateInjection(why)).toBe(true);
    });

    it("detects health/values template phrase", () => {
      const why = "The tension here is real and not resolvable by choosing correctly.";
      expect(containsTemplateInjection(why)).toBe(true);
    });

    it("detects financial template phrase", () => {
      const why = "The math matters more than the feeling here. Delay costs both directions.";
      expect(containsTemplateInjection(why)).toBe(true);
    });
  });

  describe("genuine LLM output — should NOT be detected", () => {
    it("passes genuine business analysis reasoning", () => {
      const why = "The company has 8 months of runway and a signed LOI from a paying enterprise customer. Moving forward now locks in the revenue before the competitor closes their Series A, which would dramatically change the competitive landscape and pricing pressure.";
      expect(containsTemplateInjection(why)).toBe(false);
    });

    it("passes genuine career reasoning", () => {
      const why = "You've been in the same role for three years with no promotion track visible, and the new offer pays 40% more at a company that has shipped consistently. The financial and career growth asymmetry strongly favors making the move before your current leverage (active competing offer) expires.";
      expect(containsTemplateInjection(why)).toBe(false);
    });

    it("passes genuine financial reasoning", () => {
      const why = "At 22% APR, carrying this balance for another year costs $2,640 in interest alone — more than the S&P 500's expected real return on the same capital. Paying it down first is mathematically superior to any investment except a guaranteed return above 22%.";
      expect(containsTemplateInjection(why)).toBe(false);
    });

    it("passes output with partial overlap but not exact phrases", () => {
      const why = "The decision timing matters in terms of market window. Acting late could be costly, but the specific window is defined by the competitor's release schedule.";
      expect(containsTemplateInjection(why)).toBe(false);
    });

    it("handles empty string without throwing", () => {
      expect(containsTemplateInjection("")).toBe(false);
    });

    it("handles whitespace-only input without throwing", () => {
      expect(containsTemplateInjection("   ")).toBe(false);
    });
  });

  describe("case-insensitivity", () => {
    it("detects template phrases regardless of case", () => {
      expect(containsTemplateInjection("DELAY COMPRESSES THE AVAILABLE OPTIONS")).toBe(true);
      expect(containsTemplateInjection("acting wrong is recoverable; ACTING TOO LATE often is not")).toBe(true);
    });
  });
});
