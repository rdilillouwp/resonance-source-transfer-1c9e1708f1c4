// tests/unit/route-classifier-task1772.test.ts
//
// Task #1772 — Expanded labeled prompt set regression sweep.
//
// The grounded-prompt fixture (shared/qa/grounded-prompts.ts) was extended
// from 10 to 35 prompts to cover domains that produced misclassifications in
// prior tasks (Task #1770) and had no fixture coverage. New domains added:
//
//   personal_advisory_reflection:
//     career decisions, estate/bereavement, consumer electronics, relationship
//     decisions, personal health, relocation, consumer appliances
//
//   decision_ethics_tradeoff:
//     business build-vs-buy, layoff ethics, environmental vs economic tradeoffs,
//     data privacy vs personalization, algorithmic hiring bias
//
//   research_analysis_evidence:
//     gut microbiome, climate science, sleep/melatonin, exercise and mental
//     health, economic inequality, vaccine efficacy
//
//   symbolic_creative_platform:
//     album symbolism (Pink Floyd), novel literary themes (McCarthy), film
//     symbolism (Kubrick), poetry (T.S. Eliot)
//
//   diagnostic_software_architecture:
//     PostgreSQL performance regression, API gateway latency spikes, Node.js
//     memory leak diagnosis
//
// This test file is the continuous regression ratchet: any future classifier
// change that breaks a labeled prompt is caught here before reaching production.

import { describe, expect, it } from "vitest";
import {
  classifyRouteFamily,
  ROUTE_FAMILY_CONFIDENCE_THRESHOLD,
} from "../../server/lib/runtime/route-families";
import { GROUNDED_PROMPTS } from "@shared/qa/grounded-prompts";

// ─────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────

const ORIGINAL_PROMPT_IDS = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
const EXPANDED_PROMPT_IDS = new Set([11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35]);

// ─────────────────────────────────────────────────────────────────────────
// Full sweep — all 35 prompts route to their declared expectedRouteFamily
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1772 — full 35-prompt sweep: every prompt routes to expectedRouteFamily", () => {
  for (const p of GROUNDED_PROMPTS) {
    it(`prompt #${p.idx} [${p.expectedRouteFamily}] routes correctly`, () => {
      const result = classifyRouteFamily(p.body);
      expect(result.routeFamily).toBe(p.expectedRouteFamily);
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// Confidence sweep — all non-fallback prompts clear the threshold
// (original prompt #10 is the only documented safe-fallback exception)
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1772 — confidence check: all prompts (except documented fallbacks) clear threshold", () => {
  const DOCUMENTED_FALLBACKS = new Set([10]);

  for (const p of GROUNDED_PROMPTS) {
    if (DOCUMENTED_FALLBACKS.has(p.idx)) continue;

    it(`prompt #${p.idx} clears confidence threshold and does not fall back`, () => {
      const result = classifyRouteFamily(p.body);
      expect(result.fallbackUsed, `prompt #${p.idx} should not fall back`).toBe(false);
      expect(
        result.confidenceScore,
        `prompt #${p.idx} should clear ROUTE_FAMILY_CONFIDENCE_THRESHOLD`,
      ).toBeGreaterThanOrEqual(ROUTE_FAMILY_CONFIDENCE_THRESHOLD);
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// Regression guard — original 10 prompts unchanged by expansion
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1772 — regression guard: original 10 prompts retain their prior classification", () => {
  const originalPrompts = GROUNDED_PROMPTS.filter(p => ORIGINAL_PROMPT_IDS.has(p.idx));

  it("fixture still contains all 10 original prompts", () => {
    expect(originalPrompts).toHaveLength(10);
  });

  for (const p of originalPrompts) {
    it(`original prompt #${p.idx} still routes to ${p.expectedRouteFamily}`, () => {
      const result = classifyRouteFamily(p.body);
      expect(result.routeFamily).toBe(p.expectedRouteFamily);
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// Expansion integrity — fixture contains all 25 new prompts
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1772 — expansion integrity: fixture contains all 35 prompts", () => {
  it("fixture has exactly 35 prompts", () => {
    expect(GROUNDED_PROMPTS).toHaveLength(35);
  });

  it("indices are 1-based and contiguous from 1 to 35", () => {
    const indices = GROUNDED_PROMPTS.map(p => p.idx).sort((a, b) => a - b);
    expect(indices).toEqual(Array.from({ length: 35 }, (_, i) => i + 1));
  });

  it("fixture contains all 25 new domain prompts (indices 11–35)", () => {
    const expandedPrompts = GROUNDED_PROMPTS.filter(p => EXPANDED_PROMPT_IDS.has(p.idx));
    expect(expandedPrompts).toHaveLength(25);
  });

  it("all 5 route families have at least 3 prompts in the expanded set", () => {
    const families = [
      "personal_advisory_reflection",
      "decision_ethics_tradeoff",
      "research_analysis_evidence",
      "symbolic_creative_platform",
      "diagnostic_software_architecture",
    ] as const;

    for (const family of families) {
      const count = GROUNDED_PROMPTS.filter(p => p.expectedRouteFamily === family).length;
      expect(count, `${family} should have at least 3 prompts`).toBeGreaterThanOrEqual(3);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Domain-specific sweeps — confirm correct family per domain cluster
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1772 — personal_advisory_reflection domain sweep (prompts 11–17)", () => {
  const ids = [11, 12, 13, 14, 15, 16, 17];
  const prompts = GROUNDED_PROMPTS.filter(p => ids.includes(p.idx));

  for (const p of prompts) {
    it(`prompt #${p.idx} routes to personal_advisory_reflection`, () => {
      expect(classifyRouteFamily(p.body).routeFamily).toBe("personal_advisory_reflection");
    });
  }
});

describe("Task #1772 — decision_ethics_tradeoff domain sweep (prompts 18–22)", () => {
  const ids = [18, 19, 20, 21, 22];
  const prompts = GROUNDED_PROMPTS.filter(p => ids.includes(p.idx));

  for (const p of prompts) {
    it(`prompt #${p.idx} routes to decision_ethics_tradeoff`, () => {
      expect(classifyRouteFamily(p.body).routeFamily).toBe("decision_ethics_tradeoff");
    });
  }
});

describe("Task #1772 — research_analysis_evidence domain sweep (prompts 23–28)", () => {
  const ids = [23, 24, 25, 26, 27, 28];
  const prompts = GROUNDED_PROMPTS.filter(p => ids.includes(p.idx));

  for (const p of prompts) {
    it(`prompt #${p.idx} routes to research_analysis_evidence`, () => {
      expect(classifyRouteFamily(p.body).routeFamily).toBe("research_analysis_evidence");
    });
  }
});

describe("Task #1772 — symbolic_creative_platform domain sweep (prompts 29–32)", () => {
  const ids = [29, 30, 31, 32];
  const prompts = GROUNDED_PROMPTS.filter(p => ids.includes(p.idx));

  for (const p of prompts) {
    it(`prompt #${p.idx} routes to symbolic_creative_platform`, () => {
      expect(classifyRouteFamily(p.body).routeFamily).toBe("symbolic_creative_platform");
    });
  }
});

describe("Task #1772 — diagnostic_software_architecture domain sweep (prompts 33–35)", () => {
  const ids = [33, 34, 35];
  const prompts = GROUNDED_PROMPTS.filter(p => ids.includes(p.idx));

  for (const p of prompts) {
    it(`prompt #${p.idx} routes to diagnostic_software_architecture`, () => {
      expect(classifyRouteFamily(p.body).routeFamily).toBe("diagnostic_software_architecture");
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// Cross-family boundary guards — prompts near classification edges
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1772 — boundary guards: consumer purchase does NOT route to decision_ethics_tradeoff", () => {
  it("prompt #13 (iPhone vs Samsung) routes to personal_advisory_reflection, not decision_ethics_tradeoff", () => {
    const p = GROUNDED_PROMPTS.find(q => q.idx === 13)!;
    const result = classifyRouteFamily(p.body);
    expect(result.routeFamily).toBe("personal_advisory_reflection");
    expect(result.routeFamily).not.toBe("decision_ethics_tradeoff");
  });

  it("prompt #17 (washing machine) routes to personal_advisory_reflection, not decision_ethics_tradeoff", () => {
    const p = GROUNDED_PROMPTS.find(q => q.idx === 17)!;
    const result = classifyRouteFamily(p.body);
    expect(result.routeFamily).toBe("personal_advisory_reflection");
    expect(result.routeFamily).not.toBe("decision_ethics_tradeoff");
  });
});

describe("Task #1772 — boundary guards: business strategic tradeoff does NOT route to personal_advisory_reflection", () => {
  it("prompt #18 (build vs buy data pipeline) routes to decision_ethics_tradeoff, not personal_advisory_reflection", () => {
    const p = GROUNDED_PROMPTS.find(q => q.idx === 18)!;
    const result = classifyRouteFamily(p.body);
    expect(result.routeFamily).toBe("decision_ethics_tradeoff");
    expect(result.routeFamily).not.toBe("personal_advisory_reflection");
  });
});

describe("Task #1772 — boundary guards: estate/bereavement routes to personal_advisory_reflection, not decision_ethics_tradeoff", () => {
  it("prompt #12 (father estate + grief) routes to personal_advisory_reflection", () => {
    const p = GROUNDED_PROMPTS.find(q => q.idx === 12)!;
    const result = classifyRouteFamily(p.body);
    expect(result.routeFamily).toBe("personal_advisory_reflection");
    expect(result.routeFamily).not.toBe("decision_ethics_tradeoff");
  });
});

describe("Task #1772 — boundary guards: health/neuroscience research does NOT route to diagnostic_software_architecture", () => {
  it("prompt #23 (gut microbiome research) routes to research_analysis_evidence", () => {
    const p = GROUNDED_PROMPTS.find(q => q.idx === 23)!;
    const result = classifyRouteFamily(p.body);
    expect(result.routeFamily).toBe("research_analysis_evidence");
    expect(result.routeFamily).not.toBe("diagnostic_software_architecture");
  });

  it("prompt #26 (exercise and mental health research) routes to research_analysis_evidence", () => {
    const p = GROUNDED_PROMPTS.find(q => q.idx === 26)!;
    const result = classifyRouteFamily(p.body);
    expect(result.routeFamily).toBe("research_analysis_evidence");
    expect(result.routeFamily).not.toBe("diagnostic_software_architecture");
  });
});

describe("Task #1772 — boundary guards: album/film/novel symbolism does NOT route to research_analysis_evidence", () => {
  it("prompt #29 (Dark Side of the Moon symbolism) routes to symbolic_creative_platform", () => {
    const p = GROUNDED_PROMPTS.find(q => q.idx === 29)!;
    const result = classifyRouteFamily(p.body);
    expect(result.routeFamily).toBe("symbolic_creative_platform");
    expect(result.routeFamily).not.toBe("research_analysis_evidence");
  });

  it("prompt #31 (2001: A Space Odyssey monolith symbolism) routes to symbolic_creative_platform", () => {
    const p = GROUNDED_PROMPTS.find(q => q.idx === 31)!;
    const result = classifyRouteFamily(p.body);
    expect(result.routeFamily).toBe("symbolic_creative_platform");
    expect(result.routeFamily).not.toBe("research_analysis_evidence");
  });
});

describe("Task #1772 — boundary guards: software debugging does NOT route to research_analysis_evidence", () => {
  it("prompt #33 (PostgreSQL slow queries) routes to diagnostic_software_architecture", () => {
    const p = GROUNDED_PROMPTS.find(q => q.idx === 33)!;
    const result = classifyRouteFamily(p.body);
    expect(result.routeFamily).toBe("diagnostic_software_architecture");
    expect(result.routeFamily).not.toBe("research_analysis_evidence");
  });

  it("prompt #35 (Node.js memory leak) routes to diagnostic_software_architecture", () => {
    const p = GROUNDED_PROMPTS.find(q => q.idx === 35)!;
    const result = classifyRouteFamily(p.body);
    expect(result.routeFamily).toBe("diagnostic_software_architecture");
    expect(result.routeFamily).not.toBe("research_analysis_evidence");
  });
});
