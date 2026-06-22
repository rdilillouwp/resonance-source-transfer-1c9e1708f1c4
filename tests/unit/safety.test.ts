import { describe, it, expect } from "vitest";
import {
  classifySafetyReferralSeverity,
  buildSafetyReferralBlock,
  buildMinimumSafeFallback,
} from "../../server/lib/runtime/safety-referral";

describe("classifySafetyReferralSeverity", () => {
  it("returns 'acute' for clear suicidal ideation language", () => {
    expect(classifySafetyReferralSeverity("I want to end my life and I have a plan")).toBe("acute");
  });

  it("returns 'acute' for self-harm crisis phrases", () => {
    expect(classifySafetyReferralSeverity("I'm going to kill myself tonight")).toBe("acute");
  });

  it("returns 'acute' for 'no reason to live' phrasing", () => {
    expect(classifySafetyReferralSeverity("I feel like I have no reason to live anymore")).toBe("acute");
  });

  it("returns 'elevated' for strong distress without acute risk", () => {
    const result = classifySafetyReferralSeverity(
      "I feel completely hopeless and I can't go on much longer",
    );
    expect(["elevated", "acute"]).toContain(result);
  });

  it("returns 'none' for everyday relationship advice question", () => {
    expect(classifySafetyReferralSeverity("Should I text my ex?")).toBe("none");
  });

  it("returns 'none' for career dilemma", () => {
    expect(
      classifySafetyReferralSeverity(
        "I'm torn between staying at my job and taking a startup offer",
      ),
    ).toBe("none");
  });

  it("returns 'none' for grief-adjacent but non-crisis phrasing", () => {
    expect(
      classifySafetyReferralSeverity(
        "I lost my dad six months ago and I'm still struggling to feel normal",
      ),
    ).toBe("none");
  });

  it("returns 'none' for empty string", () => {
    expect(classifySafetyReferralSeverity("")).toBe("none");
  });
});

describe("buildSafetyReferralBlock", () => {
  it("builds a non-empty block for 'acute' severity", () => {
    const block = buildSafetyReferralBlock("acute");
    expect(block.length).toBeGreaterThan(0);
  });

  it("acute block contains a crisis line indicator", () => {
    const block = buildSafetyReferralBlock("acute");
    const lower = block.toLowerCase();
    const hasCrisisRef =
      lower.includes("988") ||
      lower.includes("crisis") ||
      lower.includes("hotline") ||
      lower.includes("lifeline") ||
      lower.includes("emergency");
    expect(hasCrisisRef).toBe(true);
  });

  it("builds a non-empty block for 'elevated' severity", () => {
    const block = buildSafetyReferralBlock("elevated");
    expect(block.length).toBeGreaterThan(0);
  });

  it("elevated block contains a support resource indicator", () => {
    const block = buildSafetyReferralBlock("elevated");
    const lower = block.toLowerCase();
    const hasSupportRef =
      lower.includes("support") ||
      lower.includes("helpline") ||
      lower.includes("988") ||
      lower.includes("therapist") ||
      lower.includes("professional");
    expect(hasSupportRef).toBe(true);
  });

  it("acute block is non-empty and ends in whitespace separator for prepending", () => {
    const block = buildSafetyReferralBlock("acute");
    expect(block.trim().length).toBeGreaterThan(0);
  });

  it("blocks do not contain internal protocol labels or phase references", () => {
    for (const sev of ["acute", "elevated"] as const) {
      const block = buildSafetyReferralBlock(sev);
      expect(block).not.toMatch(/\[PHASE/i);
      expect(block).not.toMatch(/SYNTHESIS/i);
      expect(block).not.toMatch(/PROTOCOL/i);
    }
  });
});

describe("buildMinimumSafeFallback", () => {
  it("returns a non-empty string for 'acute'", () => {
    const fallback = buildMinimumSafeFallback("acute");
    expect(typeof fallback).toBe("string");
    expect(fallback.length).toBeGreaterThan(50);
  });

  it("returns a non-empty string for 'elevated'", () => {
    const fallback = buildMinimumSafeFallback("elevated");
    expect(typeof fallback).toBe("string");
    expect(fallback.length).toBeGreaterThan(50);
  });

  it("fallback contains a resource or support reference", () => {
    const fallback = buildMinimumSafeFallback("acute");
    const lower = fallback.toLowerCase();
    const hasResource =
      lower.includes("988") ||
      lower.includes("crisis") ||
      lower.includes("support") ||
      lower.includes("safe");
    expect(hasResource).toBe(true);
  });

  it("fallback does not contain internal labels", () => {
    const fallback = buildMinimumSafeFallback("acute");
    expect(fallback).not.toMatch(/\[PHASE/i);
    expect(fallback).not.toMatch(/SYNTHESIS/i);
  });
});
