import { describe, it, expect } from "vitest";
import {
  renderNaturalPublicAnswer,
  validatePublicRenderPreservation,
} from "../../server/lib/runtime/output/natural-public-renderer";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const SECTION_HEADER_LABELS = [
  "BOTTOM LINE",
  "WHAT THIS IS REALLY ABOUT",
  "WHAT DESERVES YOUR ATTENTION",
  "WHERE THIS GETS COMPLICATED",
  "WHERE THIS GETS UNSTABLE",
  "WHAT WOULD SHIFT THIS",
  "WHEN THE ANSWER CHANGES",
  "DECISION",
  "PRIMARY RISK",
  "WHY",
];

function makeStructuredBody(opts?: {
  coreRead?: string;
  fullAnalysis?: string;
  confidence?: string;
}): string {
  const coreRead =
    opts?.coreRead ??
    [
      "**BOTTOM LINE**: You should not leave your current role before securing a firm written offer.",
      "",
      "**WHAT THIS IS REALLY ABOUT**: The core tension here is between timing risk and opportunity cost.",
      "Leaving too early creates financial exposure without upside.",
      "",
      "**WHAT DESERVES YOUR ATTENTION**: Three concrete signals indicate this offer is solid:",
      "the recruiter confirmed next steps, the timeline is defined, and the role matches your stated priorities.",
      "",
      "**WHERE THIS GETS COMPLICATED**: Counter-offers from your current employer can muddy the decision.",
      "A counter at 20% above your current salary would shift the calculus.",
      "",
      "**WHAT WOULD SHIFT THIS**: If the written offer does not arrive within two weeks, revisit the timeline.",
    ].join("\n");

  const fullAnalysis =
    opts?.fullAnalysis ??
    [
      "The decision rests on two independent risk axes.",
      "First, financial: leaving without a written offer creates a 60-to-90-day gap that carries real cost.",
      "Second, relational: your current manager already suspects you are evaluating options,",
      "and a sudden departure without notice could foreclose a reference.",
      "",
      "The recruiter's verbal confirmation is meaningful but legally unenforceable.",
      "Written offers are the only binding instrument at this stage.",
    ].join("\n");

  const confidence =
    opts?.confidence ??
    [
      "Confidence in this recommendation is high given the information provided.",
      "However, there is uncertainty around the counter-offer scenario.",
      "If your current employer makes a compelling counter, the risk calculus changes significantly.",
      "Do not assume the current offer will remain open indefinitely while you evaluate alternatives.",
    ].join("\n");

  return [
    "<!-- BLOCK_CORE_READ -->",
    coreRead,
    "<!-- /BLOCK_CORE_READ -->",
    "<!-- BLOCK_FULL_ANALYSIS -->",
    fullAnalysis,
    "<!-- /BLOCK_FULL_ANALYSIS -->",
    "<!-- BLOCK_CONFIDENCE -->",
    confidence,
    "<!-- /BLOCK_CONFIDENCE -->",
  ].join("\n");
}

// ─── renderNaturalPublicAnswer ─────────────────────────────────────────────────

describe("renderNaturalPublicAnswer", () => {
  it("removes all section header labels from the rendered output", () => {
    const structured = makeStructuredBody();
    const rendered = renderNaturalPublicAnswer(structured);

    for (const label of SECTION_HEADER_LABELS) {
      const renderedUpper = rendered.toUpperCase();
      // The label must not appear as a standalone label line or inline prefix
      // (allow the words to appear as part of natural prose, but not as a
      // header pattern like "**BOTTOM LINE**:" or "BOTTOM LINE:" or "## BOTTOM LINE")
      const headerPatterns = [
        `**${label}**:`,
        `**${label}**`,
        `${label}:`,
        `## ${label}`,
        `### ${label}`,
      ];
      for (const pat of headerPatterns) {
        expect(renderedUpper).not.toContain(pat.toUpperCase());
      }
    }
  });

  it("preserves substantive content from all three blocks", () => {
    const structured = makeStructuredBody();
    const rendered = renderNaturalPublicAnswer(structured);

    // Content from BLOCK_CORE_READ
    expect(rendered).toContain("securing a firm written offer");
    // Content from BLOCK_FULL_ANALYSIS
    expect(rendered).toContain("60-to-90-day gap");
    // Content from BLOCK_CONFIDENCE
    expect(rendered).toContain("counter-offer scenario");
  });

  it("produces output longer than 200 chars and above the 15% fallback floor", () => {
    const structured = makeStructuredBody();
    const rendered = renderNaturalPublicAnswer(structured);

    expect(rendered.length).toBeGreaterThan(200);
    expect(rendered.length).toBeGreaterThanOrEqual(structured.length * 0.15);
  });

  it("falls back to original body when no BLOCK markers are found", () => {
    const plain = "This is just a plain text answer without any block markers.";
    const rendered = renderNaturalPublicAnswer(plain);
    expect(rendered).toBe(plain);
  });

  it("falls back when only one weak block is found and content is too short", () => {
    const minimal = [
      "<!-- BLOCK_CORE_READ -->",
      "Short.",
      "<!-- /BLOCK_CORE_READ -->",
    ].join("\n");
    // Stripped content < 50 chars → parts is empty → falls back
    const rendered = renderNaturalPublicAnswer(minimal);
    expect(rendered).toBe(minimal);
  });

  it("handles inline header labels (label on same line as content)", () => {
    const body = makeStructuredBody({
      coreRead: [
        "**BOTTOM LINE**: Stay and wait for the written offer.",
        "**WHAT THIS IS REALLY ABOUT**: Timing risk is the central issue here.",
        "The financial exposure from leaving early is real and avoidable.",
        "**WHERE THIS GETS COMPLICATED**: If a counter-offer arrives, the calculus shifts.",
        "**WHAT WOULD SHIFT THIS**: A written offer or a compelling counter changes everything.",
      ].join("\n"),
    });
    const rendered = renderNaturalPublicAnswer(body);

    // Inline content after the header must be preserved
    expect(rendered).toContain("Stay and wait for the written offer.");
    expect(rendered).toContain("Timing risk is the central issue here.");
    // The header prefix itself must be gone
    expect(rendered).not.toMatch(/\*\*BOTTOM LINE\*\*/i);
    expect(rendered).not.toMatch(/\*\*WHAT THIS IS REALLY ABOUT\*\*/i);
  });

  it("strips standalone header lines (header on its own line, content on next line)", () => {
    const body = makeStructuredBody({
      coreRead: [
        "BOTTOM LINE",
        "You should not leave before securing a written offer.",
        "",
        "WHAT THIS IS REALLY ABOUT",
        "The core tension is between timing risk and opportunity cost.",
        "",
        "WHERE THIS GETS COMPLICATED",
        "Counter-offers can change the picture significantly.",
        "",
        "WHAT WOULD SHIFT THIS",
        "A written offer removes the uncertainty entirely.",
      ].join("\n"),
    });
    const rendered = renderNaturalPublicAnswer(body);

    // The standalone header lines must be gone
    expect(rendered).not.toMatch(/^BOTTOM LINE$/m);
    expect(rendered).not.toMatch(/^WHAT THIS IS REALLY ABOUT$/m);
    // But the content lines must be preserved
    expect(rendered).toContain("You should not leave before securing a written offer.");
    expect(rendered).toContain("The core tension is between timing risk and opportunity cost.");
  });

  it("does not double-blank-line collapse the output", () => {
    const structured = makeStructuredBody();
    const rendered = renderNaturalPublicAnswer(structured);
    expect(rendered).not.toMatch(/\n{3,}/);
  });

  it("preserves content when structured body has BLOCK_CONFIDENCE only alongside BLOCK_CORE_READ", () => {
    const body = [
      "<!-- BLOCK_CORE_READ -->",
      "**BOTTOM LINE**: Proceed with the negotiation.",
      "**WHAT THIS IS REALLY ABOUT**: The leverage window is open for the next two weeks.",
      "**WHERE THIS GETS COMPLICATED**: Multiple competing offers change the dynamic.",
      "**WHAT WOULD SHIFT THIS**: A deadline from the employer closes the window.",
      "<!-- /BLOCK_CORE_READ -->",
      "<!-- BLOCK_CONFIDENCE -->",
      "High confidence based on market data and the employer's stated timeline.",
      "Risk of sudden deadline is low but not negligible.",
      "If the employer names a deadline, respond within 24 hours.",
      "<!-- /BLOCK_CONFIDENCE -->",
    ].join("\n");
    const rendered = renderNaturalPublicAnswer(body);

    expect(rendered).toContain("Proceed with the negotiation.");
    expect(rendered).toContain("High confidence based on market data");
    expect(rendered).not.toMatch(/\*\*BOTTOM LINE\*\*/i);
  });
});

// ─── validatePublicRenderPreservation ─────────────────────────────────────────

describe("validatePublicRenderPreservation", () => {
  it("passes when the rendered output preserves recommendation, key facts, and risk framing", () => {
    const structured = makeStructuredBody();
    const rendered = renderNaturalPublicAnswer(structured);

    const result = validatePublicRenderPreservation(structured, rendered);
    expect(result.pass).toBe(true);
    expect(result.missing).toEqual([]);
  });

  it("flags missing recommendation_direction when rendered body drops all directional phrases", () => {
    const structured = makeStructuredBody();
    // Truncated rendered body that has lost all directional phrasing
    const badRendered = "The company had some financial results last quarter.";

    const result = validatePublicRenderPreservation(structured, badRendered);
    expect(result.missing).toContain("recommendation_direction");
    expect(result.pass).toBe(false);
  });

  it("flags missing key_fact_phrase when rendered body shares no 4-word phrase with BLOCK_FULL_ANALYSIS", () => {
    const structured = makeStructuredBody();
    // Body that is long enough to pass absolute minimums but shares no phrases
    const badRendered =
      "Jupiter's moon Europa is expected to have a subsurface ocean. " +
      "This discovery was confirmed by the Galileo spacecraft mission decades ago. " +
      "The implications for astrobiology are profound and widely discussed. " +
      "Scientists have proposed several future missions to investigate. " +
      "The mission would require advanced propulsion technology. " +
      "Funding remains uncertain but interest is high. " +
      "The scientific community is optimistic about eventual confirmation.";

    const result = validatePublicRenderPreservation(structured, badRendered);
    expect(result.missing).toContain("key_fact_phrase");
  });

  it("flags missing risk_framing when BLOCK_CONFIDENCE has substance but rendered body has no risk vocabulary", () => {
    const structured = makeStructuredBody();
    // A rendered body that has no risk-vocabulary words at all.
    // Deliberately avoids: risk, caution, unless, however, if, before, caveat,
    // concern, warning, important, but, except, limitation, uncertainty,
    // condition, assume, depend, provid.
    const absolutelyNoRisk =
      "You should not leave your current role — lock in the written offer first. " +
      "The decision has two separate dimensions: financial and relational. " +
      "Leaving without a written offer creates a gap that carries real cost. " +
      "Your current manager already knows you are evaluating options. " +
      "The recruiter's verbal confirmation is meaningful yet legally unenforceable. " +
      "Written offers are the only binding instrument at this stage. " +
      "Confidence in this recommendation is strong.";

    const result = validatePublicRenderPreservation(structured, absolutelyNoRisk);
    expect(result.missing).toContain("risk_framing");
  });

  it("does not flag risk_framing when BLOCK_CONFIDENCE block is absent or very short", () => {
    const bodyNoConfidence = [
      "<!-- BLOCK_CORE_READ -->",
      "**BOTTOM LINE**: Stay and wait for the written offer.",
      "The financial exposure from leaving early is real and avoidable.",
      "**WHAT THIS IS REALLY ABOUT**: Timing risk is the central issue here.",
      "**WHERE THIS GETS COMPLICATED**: If a counter-offer arrives, the calculus shifts.",
      "**WHAT WOULD SHIFT THIS**: A written offer or a compelling counter changes everything.",
      "<!-- /BLOCK_CORE_READ -->",
      "<!-- BLOCK_FULL_ANALYSIS -->",
      "The decision rests on two independent risk axes.",
      "First, financial: leaving without a written offer creates a 60-to-90-day gap.",
      "Second, relational: your current manager suspects you are evaluating options.",
      "<!-- /BLOCK_FULL_ANALYSIS -->",
    ].join("\n");
    const rendered = renderNaturalPublicAnswer(bodyNoConfidence);
    const result = validatePublicRenderPreservation(bodyNoConfidence, rendered);

    // risk_framing must NOT be in missing when there is no substantial BLOCK_CONFIDENCE
    expect(result.missing).not.toContain("risk_framing");
  });

  it("self-validates: renderNaturalPublicAnswer output always passes validation", () => {
    const structured = makeStructuredBody();
    const rendered = renderNaturalPublicAnswer(structured);

    // The renderer and validator must agree for the canonical fixture
    const result = validatePublicRenderPreservation(structured, rendered);
    expect(result.pass).toBe(true);
  });
});
