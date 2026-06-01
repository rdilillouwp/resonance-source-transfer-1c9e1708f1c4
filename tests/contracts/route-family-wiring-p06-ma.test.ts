// ═══════════════════════════════════════════════════════════════════════════
// Task #1794 — Route classifier: M&A / corporate acquisition routing contract.
//
// P06-type prompts ("board is split, do we proceed with the $80M acquisition?")
// previously scored 0 across all route families and fell back to
// personal_advisory_reflection. That triggered the A3 personal advisory quality
// gate which demands "WHEN THIS CHANGES" conditional reasoning and "start today"
// concrete action — structural patterns suited for personal life advice, not
// board-level acquisition decisions. The synthesis produced substantive output
// that failed A3, the expansion pass could not fix it in 15 s, and the output
// was withheld.
//
// Fix: added M&A / corporate deal signals to decision_ethics_tradeoff.signalPatterns
// (Task #1794). This contract test locks that routing:
//   • P06 representative prompt classifies as decision_ethics_tradeoff
//   • confidenceScore ≥ 0.36 (≥ 1 M&A signal at the 1.2 family weight)
//   • fallbackUsed === false (A3 personal advisory gate does not fire)
//   • Anti-regression: consumer purchase and personal prompts are NOT pulled
//     into decision_ethics_tradeoff by the new M&A patterns
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  classifyRouteFamily,
  ROUTE_FAMILY_CONFIDENCE_THRESHOLD,
} from "../../server/lib/runtime/route-families";

// ─── P06 representative prompt ────────────────────────────────────────────────
// Contains: "acquiring a competitor", "board is split", "asking price", "4x ARR",
// "deal closes", "seller walks", "debt financing", "Do we proceed"
const P06_PROMPT =
  "We are a mid-market SaaS company ($50M ARR) seriously considering acquiring a " +
  "competitor that has been losing ground in our core segment. The board is split — " +
  "three directors want to proceed, two think the asking price is too high at 4x ARR. " +
  "The deal closes in 45 days or the seller walks. We would need to raise $40M in debt " +
  "financing to complete the acquisition. Do we proceed?";

// A minimal M&A prompt — single acquisition signal, minimum viable vocabulary.
const P06_MINIMAL_PROMPT =
  "Our company is considering acquiring a competitor. The board voted to explore the " +
  "deal and we need to decide whether to submit a letter of intent.";

// A personal home-buying prompt mentioning deal vocabulary — must NOT misroute via M&A patterns.
const HOME_BUYING_PROMPT =
  "We found a great house and want to make an offer. The sellers are asking $850k but " +
  "comparable homes in the area sold for less. We are nervous the deal might fall through " +
  "if we lowball. What's a reasonable offer strategy?";

// Consumer purchase prompt — must NOT be pulled by M&A deal closure language.
const CONSUMER_LAPTOP_PROMPT =
  "I'm trying to choose between a MacBook Pro and a Dell XPS for my personal use. " +
  "I mostly do creative work and some light coding. Which laptop should I buy, " +
  "and what are the main tradeoffs I should consider?";

// ─── Suite 1: P06 routes to decision_ethics_tradeoff ─────────────────────────

describe("Task #1794 — P06 M&A prompt routes to decision_ethics_tradeoff", () => {
  it("full P06 prompt classifies as decision_ethics_tradeoff", () => {
    const result = classifyRouteFamily(P06_PROMPT);
    expect(result.routeFamily).toBe("decision_ethics_tradeoff");
  });

  it("full P06 prompt does not fall back to personal_advisory_reflection", () => {
    const result = classifyRouteFamily(P06_PROMPT);
    expect(result.fallbackUsed).toBe(false);
    expect(result.routeFamily).not.toBe("personal_advisory_reflection");
  });

  it("full P06 prompt clears the confidence threshold", () => {
    const result = classifyRouteFamily(P06_PROMPT);
    expect(result.confidenceScore).toBeGreaterThanOrEqual(ROUTE_FAMILY_CONFIDENCE_THRESHOLD);
  });

  it("full P06 prompt confidence is ≥ 0.36 (requirement per task spec)", () => {
    const result = classifyRouteFamily(P06_PROMPT);
    expect(result.confidenceScore).toBeGreaterThanOrEqual(0.36);
  });

  it("full P06 prompt has matched M&A signals", () => {
    const result = classifyRouteFamily(P06_PROMPT);
    expect(result.matchedSignals.length).toBeGreaterThan(0);
  });
});

// ─── Suite 2: Minimal M&A prompt also routes correctly ───────────────────────

describe("Task #1794 — minimal M&A prompt routes to decision_ethics_tradeoff", () => {
  it("minimal prompt with acquisition + board vote classifies as decision_ethics_tradeoff", () => {
    const result = classifyRouteFamily(P06_MINIMAL_PROMPT);
    expect(result.routeFamily).toBe("decision_ethics_tradeoff");
  });

  it("minimal prompt does not fall back", () => {
    const result = classifyRouteFamily(P06_MINIMAL_PROMPT);
    expect(result.fallbackUsed).toBe(false);
  });

  it("minimal prompt clears the 0.36 confidence floor (1 M&A signal × 1.2 family weight)", () => {
    const result = classifyRouteFamily(P06_MINIMAL_PROMPT);
    expect(result.confidenceScore).toBeGreaterThanOrEqual(0.36);
  });
});

// ─── Suite 3: Anti-regression — consumer and personal prompts not pulled in ──

describe("Task #1794 — anti-regression: M&A signals do not contaminate personal / consumer prompts", () => {
  it("personal home-buying prompt with deal vocabulary routes to personal_advisory_reflection, not decision_ethics_tradeoff", () => {
    const result = classifyRouteFamily(HOME_BUYING_PROMPT);
    expect(result.routeFamily).toBe("personal_advisory_reflection");
    expect(result.routeFamily).not.toBe("decision_ethics_tradeoff");
  });

  it("consumer laptop purchase prompt routes to personal_advisory_reflection, not decision_ethics_tradeoff", () => {
    const result = classifyRouteFamily(CONSUMER_LAPTOP_PROMPT);
    expect(result.routeFamily).toBe("personal_advisory_reflection");
    expect(result.routeFamily).not.toBe("decision_ethics_tradeoff");
  });
});

// ─── Suite 4: Existing grounded prompts unchanged (no regressions) ────────────

describe("Task #1794 — regression guard: key existing prompts unaffected by M&A signals", () => {
  it("build-vs-buy strategic prompt still routes to decision_ethics_tradeoff (was already correct)", () => {
    const buildVsBuy =
      "Our engineering team is evaluating whether to build vs. buy a data pipeline solution. " +
      "We have limited engineering bandwidth and 6 months of runway. Should we proceed " +
      "with an in-house build or onboard a third-party vendor?";
    expect(classifyRouteFamily(buildVsBuy).routeFamily).toBe("decision_ethics_tradeoff");
  });

  it("grief/estate prompt still routes to personal_advisory_reflection (bereavement override unaffected)", () => {
    const griefEstate =
      "My mother passed away three months ago and I'm dealing with her estate. " +
      "I keep wondering whether I should push through and make all the decisions now " +
      "or delay dealing with estate matters until I feel less overwhelmed by my grief. " +
      "What decisions should I prioritize first?";
    const result = classifyRouteFamily(griefEstate);
    expect(result.routeFamily).toBe("personal_advisory_reflection");
  });

  it("PostgreSQL performance regression prompt still routes to diagnostic_software_architecture", () => {
    const postgresPrompt =
      "Our PostgreSQL database has been showing severe performance degradation after " +
      "adding 50 million rows to the events table last week. Queries that took 200ms " +
      "now take 8 seconds. We need to diagnose and fix this regression before the end " +
      "of the quarter. What should we investigate?";
    expect(classifyRouteFamily(postgresPrompt).routeFamily).toBe("diagnostic_software_architecture");
  });
});
