// tests/unit/route-classifier-task1770.test.ts
//
// Task #1770 — Route classifier misclassification fixes.
//
// Locks the corrected behavior for 4 confirmed misclassifications found by
// the Phase A/C diagnostic (Task #1769). Each test includes a regression
// guard asserting that the fix does NOT break any of the 10 grounded prompts
// from the prior suite (route-classifier-task1237.test.ts).
//
// Misclassifications fixed:
//   1. Grief/estate prompts:          decision_ethics_tradeoff → personal_advisory_reflection
//   2. Album/artist symbolism:        personal_advisory_reflection → symbolic_creative_platform
//   3. Consumer purchase (laptop):    decision_ethics_tradeoff → personal_advisory_reflection
//   4. Sleep/cognitive performance:   diagnostic_software_architecture → research_analysis_evidence

import { describe, expect, it } from "vitest";
import {
  classifyRouteFamily,
  ROUTE_FAMILY_CONFIDENCE_THRESHOLD,
} from "../../server/lib/runtime/route-families";
import { GROUNDED_PROMPTS } from "@shared/qa/grounded-prompts";

// ─────────────────────────────────────────────────────────────────────────
// Representative prompts for each of the 4 fixed misclassifications.
// These were confirmed to misroute before the Task #1770 fixes.
// ─────────────────────────────────────────────────────────────────────────

const GRIEF_ESTATE_PROMPT =
  "My mother passed away three months ago and I'm dealing with her estate. " +
  "I keep wondering whether I should push through and make all the decisions now " +
  "or delay dealing with estate matters until I feel less overwhelmed by my grief. " +
  "What decisions should I prioritize first?";

const ALBUM_ARTIST_SYMBOLISM_PROMPT =
  "I've been thinking a lot about what the album 'OK Computer' by Radiohead symbolizes " +
  "about modern alienation. What does the artist's choice of imagery and song structure " +
  "symbolize, and how do those symbols reinforce the album's central themes?";

const CONSUMER_LAPTOP_PROMPT =
  "I'm trying to choose between a MacBook Pro and a Dell XPS for my personal use. " +
  "I mostly do creative work and some light coding. Which laptop should I buy, " +
  "and what are the main tradeoffs I should consider?";

const SLEEP_COGNITIVE_RESEARCH_PROMPT =
  "What does the current research say about the relationship between sleep quality " +
  "and cognitive performance? I'm interested in the neuroscience of how sleep " +
  "deprivation affects memory consolidation, attention, and decision-making ability.";

// ─────────────────────────────────────────────────────────────────────────
// Fix 1: Grief/estate prompt → personal_advisory_reflection
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1770 fix 1 — grief/estate prompts route to personal_advisory_reflection", () => {
  it("grief/estate prompt classifies to personal_advisory_reflection", () => {
    const result = classifyRouteFamily(GRIEF_ESTATE_PROMPT);
    expect(result.routeFamily).toBe("personal_advisory_reflection");
  });

  it("grief/estate prompt clears the confidence threshold (not a fallback)", () => {
    const result = classifyRouteFamily(GRIEF_ESTATE_PROMPT);
    expect(result.fallbackUsed).toBe(false);
    expect(result.confidenceScore).toBeGreaterThanOrEqual(ROUTE_FAMILY_CONFIDENCE_THRESHOLD);
  });

  it("bereavement/estate override fires — matchedSignals contain the precedence marker", () => {
    const result = classifyRouteFamily(GRIEF_ESTATE_PROMPT);
    const hasMarker = result.matchedSignals.some(s =>
      s.includes("precedence_personal_over_decision_ethics_bereavement"),
    );
    expect(hasMarker).toBe(true);
  });

  it("regression guard — prompt #3 (aestheticizing trauma) still routes to decision_ethics_tradeoff", () => {
    const p3 = GROUNDED_PROMPTS.find(p => p.idx === 3)!;
    const result = classifyRouteFamily(p3.body);
    expect(result.routeFamily).toBe("decision_ethics_tradeoff");
  });

  it("regression guard — prompt #4 (content moderation) still routes to decision_ethics_tradeoff", () => {
    const p4 = GROUNDED_PROMPTS.find(p => p.idx === 4)!;
    const result = classifyRouteFamily(p4.body);
    expect(result.routeFamily).toBe("decision_ethics_tradeoff");
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Fix 2: Album/artist symbolism → symbolic_creative_platform
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1770 fix 2 — album/artist symbolism prompts route to symbolic_creative_platform", () => {
  it("album/artist symbolism prompt classifies to symbolic_creative_platform", () => {
    const result = classifyRouteFamily(ALBUM_ARTIST_SYMBOLISM_PROMPT);
    expect(result.routeFamily).toBe("symbolic_creative_platform");
  });

  it("album/artist symbolism prompt clears the confidence threshold", () => {
    const result = classifyRouteFamily(ALBUM_ARTIST_SYMBOLISM_PROMPT);
    expect(result.fallbackUsed).toBe(false);
    expect(result.confidenceScore).toBeGreaterThanOrEqual(ROUTE_FAMILY_CONFIDENCE_THRESHOLD);
  });

  it("regression guard — prompt #5 (familiar symbolism / critically evaluate) still routes to research_analysis_evidence", () => {
    const p5 = GROUNDED_PROMPTS.find(p => p.idx === 5)!;
    const result = classifyRouteFamily(p5.body);
    expect(result.routeFamily).toBe("research_analysis_evidence");
  });

  it("regression guard — prompt #1 (grief painting / personal processing) still routes to personal_advisory_reflection", () => {
    const p1 = GROUNDED_PROMPTS.find(p => p.idx === 1)!;
    const result = classifyRouteFamily(p1.body);
    expect(result.routeFamily).toBe("personal_advisory_reflection");
  });

  it("regression guard — prompt #7 (breakup / artwork projection) still routes to personal_advisory_reflection", () => {
    const p7 = GROUNDED_PROMPTS.find(p => p.idx === 7)!;
    const result = classifyRouteFamily(p7.body);
    expect(result.routeFamily).toBe("personal_advisory_reflection");
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Fix 3: Consumer product purchase → personal_advisory_reflection
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1770 fix 3 — consumer product purchase prompts route to personal_advisory_reflection", () => {
  it("consumer laptop comparison prompt classifies to personal_advisory_reflection", () => {
    const result = classifyRouteFamily(CONSUMER_LAPTOP_PROMPT);
    expect(result.routeFamily).toBe("personal_advisory_reflection");
  });

  it("consumer laptop comparison prompt clears the confidence threshold", () => {
    const result = classifyRouteFamily(CONSUMER_LAPTOP_PROMPT);
    expect(result.fallbackUsed).toBe(false);
    expect(result.confidenceScore).toBeGreaterThanOrEqual(ROUTE_FAMILY_CONFIDENCE_THRESHOLD);
  });

  it("additional consumer device prompts also route to personal_advisory_reflection", () => {
    const phonePrompt = "I can't decide which phone to get — the iPhone 16 or a Samsung Galaxy S25. Which smartphone should I buy for everyday use?";
    const result = classifyRouteFamily(phonePrompt);
    expect(result.routeFamily).toBe("personal_advisory_reflection");
  });

  it("regression guard — build-vs-buy strategic prompt still routes to decision_ethics_tradeoff", () => {
    const buildVsBuy =
      "Our engineering team is evaluating whether to build vs. buy a data pipeline solution. " +
      "We have limited engineering bandwidth and 6 months of runway. Should we proceed " +
      "with an in-house build or onboard a third-party vendor?";
    const result = classifyRouteFamily(buildVsBuy);
    expect(result.routeFamily).toBe("decision_ethics_tradeoff");
  });

  it("regression guard — prompt #3 (aestheticizing trauma) still routes to decision_ethics_tradeoff", () => {
    const p3 = GROUNDED_PROMPTS.find(p => p.idx === 3)!;
    expect(classifyRouteFamily(p3.body).routeFamily).toBe("decision_ethics_tradeoff");
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Fix 4: Sleep/cognitive performance research → research_analysis_evidence
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1770 fix 4 — sleep/cognitive performance prompts route to research_analysis_evidence", () => {
  it("sleep/cognitive performance prompt classifies to research_analysis_evidence", () => {
    const result = classifyRouteFamily(SLEEP_COGNITIVE_RESEARCH_PROMPT);
    expect(result.routeFamily).toBe("research_analysis_evidence");
  });

  it("sleep/cognitive performance prompt clears the confidence threshold", () => {
    const result = classifyRouteFamily(SLEEP_COGNITIVE_RESEARCH_PROMPT);
    expect(result.fallbackUsed).toBe(false);
    expect(result.confidenceScore).toBeGreaterThanOrEqual(ROUTE_FAMILY_CONFIDENCE_THRESHOLD);
  });

  it("neuroscience-only prompt also routes to research_analysis_evidence", () => {
    const neurosciencePrompt =
      "What does recent neuroscience research tell us about the role of the hippocampus " +
      "in memory consolidation during sleep, and how does chronic sleep deprivation " +
      "affect long-term cognitive function?";
    const result = classifyRouteFamily(neurosciencePrompt);
    expect(result.routeFamily).toBe("research_analysis_evidence");
  });

  it("regression guard — software architecture prompt still routes to diagnostic_software_architecture", () => {
    const softwarePrompt =
      "Our microservices deployment on Kubernetes is showing high latency under load. " +
      "We need to debug the performance issue across the API gateway, caching layer, " +
      "and database query pipeline. What architecture changes should we consider?";
    const result = classifyRouteFamily(softwarePrompt);
    expect(result.routeFamily).toBe("diagnostic_software_architecture");
  });

  it("regression guard — prompt #6 (reasoning bias research) still routes to research_analysis_evidence", () => {
    const p6 = GROUNDED_PROMPTS.find(p => p.idx === 6)!;
    expect(classifyRouteFamily(p6.body).routeFamily).toBe("research_analysis_evidence");
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Full grounded-prompt sweep — all 10 prompts retain prior classification
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1770 — full grounded-prompt sweep: no regressions from any fix", () => {
  for (const p of GROUNDED_PROMPTS) {
    it(`grounded prompt #${p.idx} still routes to ${p.expectedRouteFamily}`, () => {
      const result = classifyRouteFamily(p.body);
      expect(result.routeFamily).toBe(p.expectedRouteFamily);
    });
  }
});
