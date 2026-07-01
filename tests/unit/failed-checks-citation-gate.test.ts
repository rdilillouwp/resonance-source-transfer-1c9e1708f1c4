/**
 * Task #2230 (WS4) — post-synthesis citation / URL grounding gate.
 *
 * The public-response assembler has no runtime-collected source registry, so a
 * URL/hyperlink in the public body cannot be traced to a source gathered for the
 * session and must not be shipped as if it were a real citation. These tests
 * cover the pure strip logic and the "answer gutted → collapse" signal, plus the
 * conservative scope (bare numbers and non-URL bracketed enumerations survive).
 */

import { describe, test, expect } from "vitest";
import type { PublicResponse } from "@shared/canonical-types";
import {
  neutralizeUnbackedCitations,
  stripUnbackedCitationsFromResponse,
} from "../../server/lib/runtime/output/public-response-assembler";

describe("neutralizeUnbackedCitations", () => {
  test("strips a bare https URL", () => {
    const r = neutralizeUnbackedCitations("See https://example.com/report for details");
    expect(r.removed).toBe(1);
    expect(r.text).not.toContain("http");
    expect(r.text).toContain("See");
    expect(r.text).toContain("for details");
  });

  test("keeps the markdown link label, drops the URL target", () => {
    const r = neutralizeUnbackedCitations("Read [the full guide](https://x.com/g) now");
    expect(r.removed).toBe(1);
    expect(r.text).toContain("the full guide");
    expect(r.text).not.toContain("http");
    expect(r.text).not.toContain("x.com");
  });

  test("strips a www. URL", () => {
    const r = neutralizeUnbackedCitations("Visit www.example.com today");
    expect(r.removed).toBe(1);
    expect(r.text).not.toContain("www.example.com");
  });

  test("leaves bare numbers and percentages untouched", () => {
    const r = neutralizeUnbackedCitations("There are 3 options and 47% support it");
    expect(r.removed).toBe(0);
    expect(r.text).toBe("There are 3 options and 47% support it");
  });

  test("leaves non-URL bracketed enumerations untouched", () => {
    const r = neutralizeUnbackedCitations("Consider point [1] and point [2]");
    expect(r.removed).toBe(0);
    expect(r.text).toBe("Consider point [1] and point [2]");
  });

  test("is idempotent", () => {
    const once = neutralizeUnbackedCitations("A https://a.com B").text;
    const twice = neutralizeUnbackedCitations(once).text;
    expect(twice).toBe(once);
  });
});

describe("stripUnbackedCitationsFromResponse", () => {
  function base(overrides: Partial<PublicResponse> = {}): PublicResponse {
    return {
      confidencePosture: "useful_but_conditional",
      confidenceReason: "Grounded in the provided context.",
      ...overrides,
    };
  }

  test("flags answerGutted when the answer is only an unbacked URL", () => {
    const resp = base({ answer: "https://only-a-link.example.com" });
    const out = stripUnbackedCitationsFromResponse(resp);
    expect(out.answerGutted).toBe(true);
    expect(out.removedTotal).toBeGreaterThanOrEqual(1);
    expect(resp.answer?.trim()).toBe("");
  });

  test("does NOT flag answerGutted when the answer retains substantive content", () => {
    const resp = base({ answer: "Choose option B. More at https://x.com/b" });
    const out = stripUnbackedCitationsFromResponse(resp);
    expect(out.answerGutted).toBe(false);
    expect(resp.answer).toContain("Choose option B.");
    expect(resp.answer).not.toContain("http");
  });

  test("strips URLs from reason + array body fields and counts removals", () => {
    const resp = base({
      confidenceReason: "Because https://src.example.com backs it",
      whyImLeaningThisWay: ["Grounded, see https://a.example.com"],
    });
    const out = stripUnbackedCitationsFromResponse(resp);
    expect(out.removedTotal).toBeGreaterThanOrEqual(2);
    expect(resp.confidenceReason).not.toContain("http");
    expect(resp.whyImLeaningThisWay?.[0]).not.toContain("http");
  });
});
