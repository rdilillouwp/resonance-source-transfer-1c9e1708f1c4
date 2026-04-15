import { describe, test, expect } from "vitest";
import {
  resolveCanonicalKey,
  normalizeHeadingLabel,
  normalizeSections,
  coalesceSections,
  sortNormalizedSections,
  adaptLegacyRunToSections,
  normalizeRawProtocolText,
  isKnownCanonicalSection,
  CANONICAL_LABELS,
  CANONICAL_ORDER,
} from "../client/src/lib/normalize-sections";

describe("resolveCanonicalKey", () => {
  test("maps known aliases to correct canonical keys", () => {
    expect(resolveCanonicalKey("BOTTOM LINE")).toBe("decision");
    expect(resolveCanonicalKey("DECISION")).toBe("decision");
    expect(resolveCanonicalKey("ANSWER")).toBe("decision");
    expect(resolveCanonicalKey("WHY")).toBe("why");
    expect(resolveCanonicalKey("REASONING")).toBe("why");
    expect(resolveCanonicalKey("WHAT MATTERS MOST")).toBe("key_factors");
    expect(resolveCanonicalKey("KEY FACTORS")).toBe("key_factors");
    expect(resolveCanonicalKey("MAIN RISK")).toBe("risks");
    expect(resolveCanonicalKey("RISKS")).toBe("risks");
    expect(resolveCanonicalKey("WHERE THIS GETS UNSTABLE")).toBe("risks");
    expect(resolveCanonicalKey("WHEN THE ANSWER CHANGES")).toBe("when_changes");
    expect(resolveCanonicalKey("WHEN THIS CHANGES")).toBe("when_changes");
    expect(resolveCanonicalKey("WHAT WOULD CHANGE THE ANSWER")).toBe("when_changes");
    expect(resolveCanonicalKey("TRUST LINE")).toBe("confidence");
    expect(resolveCanonicalKey("DECISION SIGNAL")).toBe("confidence");
    expect(resolveCanonicalKey("CONFIDENCE")).toBe("confidence");
    expect(resolveCanonicalKey("FULL ANALYSIS")).toBe("full_analysis");
    expect(resolveCanonicalKey("DEEP VIEW")).toBe("additional_context");
    expect(resolveCanonicalKey("WHAT TO DO NEXT")).toBe("additional_context");
    expect(resolveCanonicalKey("NEXT STEPS")).toBe("additional_context");
    expect(resolveCanonicalKey("SCORECARD")).toBe("scorecard");
    expect(resolveCanonicalKey("EXECUTION TRACE")).toBe("execution_trace");
    expect(resolveCanonicalKey("EXECUTIVE BRIEF")).toBe("executive_brief");
  });

  test("strips trailing colon before matching", () => {
    expect(resolveCanonicalKey("BOTTOM LINE:")).toBe("decision");
    expect(resolveCanonicalKey("DECISION:")).toBe("decision");
    expect(resolveCanonicalKey("WHY:")).toBe("why");
    expect(resolveCanonicalKey("MAIN RISK:")).toBe("risks");
    expect(resolveCanonicalKey("CONFIDENCE:")).toBe("confidence");
  });

  test("is case-insensitive", () => {
    expect(resolveCanonicalKey("bottom line")).toBe("decision");
    expect(resolveCanonicalKey("Bottom Line")).toBe("decision");
    expect(resolveCanonicalKey("What Matters Most")).toBe("key_factors");
    expect(resolveCanonicalKey("Why This Is the Right Call")).toBe("why");
  });

  test("returns unknown for unmapped labels", () => {
    expect(resolveCanonicalKey("RANDOM HEADING")).toBe("unknown");
    expect(resolveCanonicalKey("SOME AI GENERATED TEXT")).toBe("unknown");
    expect(resolveCanonicalKey("")).toBe("unknown");
    expect(resolveCanonicalKey("STATUS STRIP")).toBe("unknown");
  });
});

describe("normalizeHeadingLabel", () => {
  test("returns canonical display labels for known keys", () => {
    expect(normalizeHeadingLabel("BOTTOM LINE")).toBe("Decision");
    expect(normalizeHeadingLabel("DECISION")).toBe("Decision");
    expect(normalizeHeadingLabel("WHY")).toBe("Why");
    expect(normalizeHeadingLabel("WHAT MATTERS MOST")).toBe("Key Factors");
    expect(normalizeHeadingLabel("MAIN RISK")).toBe("Risks");
    expect(normalizeHeadingLabel("WHEN THE ANSWER CHANGES")).toBe("When This Changes");
    expect(normalizeHeadingLabel("TRUST LINE")).toBe("Confidence");
    expect(normalizeHeadingLabel("FULL ANALYSIS")).toBe("Full Analysis");
    expect(normalizeHeadingLabel("DEEP VIEW")).toBe("Additional Context");
    expect(normalizeHeadingLabel("WHAT TO DO NEXT")).toBe("Additional Context");
    expect(normalizeHeadingLabel("SCORECARD")).toBe("Scorecard");
    expect(normalizeHeadingLabel("EXECUTIVE BRIEF")).toBe("Executive Brief");
  });

  test("returns Additional Analysis for unknown labels", () => {
    expect(normalizeHeadingLabel("RANDOM HEADING")).toBe("Additional Analysis");
    expect(normalizeHeadingLabel("SOME AI OUTPUT")).toBe("Additional Analysis");
    expect(normalizeHeadingLabel("WHATNOT")).toBe("Additional Analysis");
  });
});

describe("isKnownCanonicalSection", () => {
  test("returns true for known aliases", () => {
    expect(isKnownCanonicalSection("BOTTOM LINE")).toBe(true);
    expect(isKnownCanonicalSection("DECISION")).toBe(true);
    expect(isKnownCanonicalSection("WHAT MATTERS MOST")).toBe(true);
    expect(isKnownCanonicalSection("DEEP VIEW")).toBe(true);
  });

  test("returns false for unmapped labels", () => {
    expect(isKnownCanonicalSection("RANDOM HEADING")).toBe(false);
    expect(isKnownCanonicalSection("")).toBe(false);
  });
});

describe("normalizeSections", () => {
  test("maps sections to canonical NormalizedSection objects", () => {
    const result = normalizeSections([
      { label: "BOTTOM LINE", content: "Go ahead." },
      { label: "MAIN RISK", content: "Market timing." },
    ]);
    expect(result[0].canonicalKey).toBe("decision");
    expect(result[0].renderLabel).toBe("Decision");
    expect(result[0].content).toBe("Go ahead.");
    expect(result[1].canonicalKey).toBe("risks");
    expect(result[1].renderLabel).toBe("Risks");
  });

  test("assigns unknown key for unmapped labels", () => {
    const result = normalizeSections([{ label: "CUSTOM SECTION", content: "content" }]);
    expect(result[0].canonicalKey).toBe("unknown");
    expect(result[0].renderLabel).toBe("Additional Analysis");
  });
});

describe("coalesceSections", () => {
  test("merges sections with the same canonical key", () => {
    const sections = normalizeSections([
      { label: "BOTTOM LINE", content: "First decision." },
      { label: "DECISION", content: "Second decision." },
    ]);
    const coalesced = coalesceSections(sections);
    expect(coalesced).toHaveLength(1);
    expect(coalesced[0].canonicalKey).toBe("decision");
    expect(coalesced[0].content).toContain("First decision.");
    expect(coalesced[0].content).toContain("Second decision.");
  });

  test("keeps distinct canonical keys as separate sections", () => {
    const sections = normalizeSections([
      { label: "DECISION", content: "Go ahead." },
      { label: "MAIN RISK", content: "Market timing." },
    ]);
    const coalesced = coalesceSections(sections);
    expect(coalesced).toHaveLength(2);
  });

  test("handles empty input", () => {
    expect(coalesceSections([])).toEqual([]);
  });
});

describe("sortNormalizedSections", () => {
  test("sorts sections by canonical order", () => {
    const sections = normalizeSections([
      { label: "MAIN RISK", content: "Risk content." },
      { label: "DECISION", content: "Decision content." },
      { label: "EXECUTIVE BRIEF", content: "Brief content." },
    ]);
    const sorted = sortNormalizedSections(sections);
    expect(sorted[0].canonicalKey).toBe("executive_brief");
    expect(sorted[1].canonicalKey).toBe("decision");
    expect(sorted[2].canonicalKey).toBe("risks");
  });

  test("orders unknown sections last", () => {
    const sections = normalizeSections([
      { label: "CUSTOM HEADING", content: "Unknown." },
      { label: "DECISION", content: "Decided." },
    ]);
    const sorted = sortNormalizedSections(sections);
    expect(sorted[0].canonicalKey).toBe("decision");
    expect(sorted[1].canonicalKey).toBe("unknown");
  });
});

describe("adaptLegacyRunToSections", () => {
  test("maps legacy run fields to normalized sections", () => {
    const result = adaptLegacyRunToSections({
      bottomLine: "Go ahead.",
      mainRisk: "Market timing.",
      confidence: "High.",
    });
    const keys = result.map(s => s.canonicalKey);
    expect(keys).toContain("decision");
    expect(keys).toContain("risks");
    expect(keys).toContain("confidence");
  });

  test("coalesces bottom line and answer to single decision section", () => {
    const result = adaptLegacyRunToSections({
      bottomLine: "Bottom line content.",
      answer: "Answer content.",
    });
    const decisionSections = result.filter(s => s.canonicalKey === "decision");
    expect(decisionSections).toHaveLength(1);
    expect(decisionSections[0].content).toContain("Bottom line content.");
    expect(decisionSections[0].content).toContain("Answer content.");
  });

  test("maps deepView to additional_context (not full_analysis)", () => {
    const result = adaptLegacyRunToSections({
      fullAnalysis: "Full analysis content.",
      deepView: "Deep view content.",
    });
    const fullAnalysis = result.find(s => s.canonicalKey === "full_analysis");
    const additionalContext = result.find(s => s.canonicalKey === "additional_context");
    expect(fullAnalysis?.content).toBe("Full analysis content.");
    expect(additionalContext?.content).toBe("Deep view content.");
  });

  test("returns sections in canonical order", () => {
    const result = adaptLegacyRunToSections({
      confidence: "High.",
      bottomLine: "Go.",
      mainRisk: "Low.",
    });
    const orders = result.map(s => s.order);
    for (let i = 1; i < orders.length; i++) {
      expect(orders[i]).toBeGreaterThanOrEqual(orders[i - 1]);
    }
  });

  test("includes additional sections", () => {
    const result = adaptLegacyRunToSections({
      bottomLine: "Decision.",
      additionalSections: [{ label: "SCORECARD", content: "Scores." }],
    });
    const scorecard = result.find(s => s.canonicalKey === "scorecard");
    expect(scorecard?.content).toBe("Scores.");
  });

  test("returns empty array for empty input", () => {
    expect(adaptLegacyRunToSections({})).toEqual([]);
  });
});

describe("normalizeRawProtocolText", () => {
  test("replaces known all-caps headings with canonical label", () => {
    const input = "BOTTOM LINE\nGo ahead.\n\nMAIN RISK\nMarket timing.";
    const output = normalizeRawProtocolText(input);
    expect(output).toContain("DECISION");
    expect(output).not.toContain("BOTTOM LINE");
    expect(output).toContain("RISKS");
    expect(output).not.toContain("MAIN RISK");
    expect(output).toContain("Go ahead.");
    expect(output).toContain("Market timing.");
  });

  test("strips markdown markers before resolving", () => {
    const input = "## BOTTOM LINE\nGo ahead.\n# DECISION\nAlso go.";
    const output = normalizeRawProtocolText(input);
    expect(output).not.toContain("## BOTTOM LINE");
    expect(output).not.toContain("# DECISION");
    expect(output).not.toContain("BOTTOM LINE");
    expect(output).toContain("DECISION");
  });

  test("preserves HTML comment block markers", () => {
    const input = "<!-- BLOCK_FULL_ANALYSIS -->\nSome content.";
    const output = normalizeRawProtocolText(input);
    expect(output).toContain("<!-- BLOCK_FULL_ANALYSIS -->");
  });

  test("replaces unknown all-caps headings with ADDITIONAL ANALYSIS", () => {
    const input = "SOME CUSTOM HEADING\nContent below.";
    const output = normalizeRawProtocolText(input);
    expect(output).toContain("ADDITIONAL ANALYSIS");
    expect(output).not.toContain("SOME CUSTOM HEADING");
  });

  test("does not modify regular paragraph text", () => {
    const input = "This is a regular sentence.\nAnother line of text.";
    const output = normalizeRawProtocolText(input);
    expect(output).toBe(input);
  });

  test("handles bracketed lines without modifying them", () => {
    const input = "[DECISION]\nContent.";
    const output = normalizeRawProtocolText(input);
    expect(output).toBe(input);
  });
});

describe("CANONICAL_LABELS", () => {
  test("why label is Why (not Why This Is the Right Call)", () => {
    expect(CANONICAL_LABELS.why).toBe("Why");
  });

  test("unknown label is Additional Analysis", () => {
    expect(CANONICAL_LABELS.unknown).toBe("Additional Analysis");
  });

  test("additional_context label is Additional Context", () => {
    expect(CANONICAL_LABELS.additional_context).toBe("Additional Context");
  });
});

describe("CANONICAL_ORDER", () => {
  test("executive_brief comes before decision", () => {
    expect(CANONICAL_ORDER.executive_brief).toBeLessThan(CANONICAL_ORDER.decision);
  });

  test("decision comes before why", () => {
    expect(CANONICAL_ORDER.decision).toBeLessThan(CANONICAL_ORDER.why);
  });

  test("full_analysis comes before additional_context", () => {
    expect(CANONICAL_ORDER.full_analysis).toBeLessThan(CANONICAL_ORDER.additional_context);
  });

  test("unknown section has highest order", () => {
    const knownOrders = Object.entries(CANONICAL_ORDER)
      .filter(([key]) => key !== "unknown")
      .map(([, order]) => order);
    expect(CANONICAL_ORDER.unknown).toBeGreaterThan(Math.max(...knownOrders));
  });
});
