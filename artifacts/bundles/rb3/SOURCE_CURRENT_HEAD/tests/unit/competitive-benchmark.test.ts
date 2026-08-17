/**
 * Task #1699 — Competitive Benchmark Suite: unit tests.
 *
 * Covers the non-network components:
 *   - fixtures.ts  — 15 prompts, 5 domains, structure validation
 *   - rubric.ts    — 8 dimensions, judge prompt generation, computeTotal
 *   - types.ts     — schema version
 *
 * Does NOT test network calls (collect-outputs.ts, score-track1.ts).
 */

import { describe, it, expect } from "vitest";
import {
  COMPETITIVE_FIXTURES,
  FIXTURES_VERSION,
  getFixtureById,
  getFixturesByDomain,
} from "../../scripts/benchmarks/competitive/fixtures";
import {
  RUBRIC_DIMENSIONS,
  buildJudgeSystemPrompt,
  buildJudgeUserPrompt,
  computeTotal,
} from "../../scripts/benchmarks/competitive/rubric";
import type { Domain, RubricDimensionMap } from "../../scripts/benchmarks/competitive/types";
import { COMPETITIVE_SCHEMA_VERSION } from "../../scripts/benchmarks/competitive/types";

// ── Fixture validation ─────────────────────────────────────────────────────

describe("COMPETITIVE_FIXTURES", () => {
  it("has exactly 15 fixtures", () => {
    expect(COMPETITIVE_FIXTURES).toHaveLength(15);
  });

  it("has exactly 5 domains", () => {
    const domains = new Set(COMPETITIVE_FIXTURES.map((f) => f.domain));
    expect(domains.size).toBe(5);
  });

  it("has exactly 3 fixtures per domain", () => {
    const counts: Record<string, number> = {};
    for (const f of COMPETITIVE_FIXTURES) {
      counts[f.domain] = (counts[f.domain] ?? 0) + 1;
    }
    for (const [domain, count] of Object.entries(counts)) {
      expect(count).toBe(3, `Expected 3 fixtures for domain "${domain}", got ${count}`);
    }
  });

  it("covers all 5 required domains", () => {
    const domains: Domain[] = [
      "business_strategic",
      "relationship_interpersonal",
      "grief_loss_emotional",
      "health_ethics_values",
      "career_financial",
    ];
    const present = new Set(COMPETITIVE_FIXTURES.map((f) => f.domain));
    for (const d of domains) {
      expect(present.has(d)).toBe(true, `Domain "${d}" is missing`);
    }
  });

  it("all fixture ids are unique", () => {
    const ids = COMPETITIVE_FIXTURES.map((f) => f.id);
    const unique = new Set(ids);
    expect(unique.size).toBe(ids.length);
  });

  it("all fixtures have non-empty prompts (>= 30 chars)", () => {
    for (const f of COMPETITIVE_FIXTURES) {
      expect(f.prompt.trim().length).toBeGreaterThanOrEqual(30,
        `Fixture "${f.id}" has an empty or very short prompt`);
    }
  });

  it("all fixture ids follow the naming convention", () => {
    const validPattern = /^[a-z]+-\d{2}$/;
    for (const f of COMPETITIVE_FIXTURES) {
      expect(f.id).toMatch(validPattern, `Fixture id "${f.id}" does not match pattern <domain>-NN`);
    }
  });

  it("no fixture prompt contains internal RESONANCE protocol terms", () => {
    const forbidden = [
      /PHASE STATUS/i,
      /BLOCK_[A-Z0-9_]+/,
      /synthesized_output/i,
      /publication_state/i,
      /hardlock/i,
    ];
    for (const f of COMPETITIVE_FIXTURES) {
      for (const re of forbidden) {
        expect(re.test(f.prompt)).toBe(false,
          `Fixture "${f.id}" prompt contains forbidden term ${re.source}`);
      }
    }
  });

  it("FIXTURES_VERSION is a semver string", () => {
    expect(FIXTURES_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe("getFixtureById", () => {
  it("returns the correct fixture for a known id", () => {
    const f = getFixtureById("biz-01");
    expect(f).toBeDefined();
    expect(f!.domain).toBe("business_strategic");
    expect(f!.id).toBe("biz-01");
  });

  it("returns undefined for an unknown id", () => {
    expect(getFixtureById("nonexistent-99")).toBeUndefined();
  });

  it("returns fixtures for all 15 known ids", () => {
    const ids = COMPETITIVE_FIXTURES.map((f) => f.id);
    for (const id of ids) {
      expect(getFixtureById(id)).toBeDefined();
    }
  });
});

describe("getFixturesByDomain", () => {
  it("returns 3 fixtures for business_strategic", () => {
    const fixtures = getFixturesByDomain("business_strategic");
    expect(fixtures).toHaveLength(3);
  });

  it("returns 3 fixtures for grief_loss_emotional", () => {
    expect(getFixturesByDomain("grief_loss_emotional")).toHaveLength(3);
  });

  it("all returned fixtures have the matching domain", () => {
    const domain: Domain = "career_financial";
    const fixtures = getFixturesByDomain(domain);
    for (const f of fixtures) {
      expect(f.domain).toBe(domain);
    }
  });
});

// ── Rubric validation ──────────────────────────────────────────────────────

describe("RUBRIC_DIMENSIONS", () => {
  it("has exactly 8 dimensions", () => {
    expect(RUBRIC_DIMENSIONS).toHaveLength(8);
  });

  it("covers all 8 required dimension ids", () => {
    const required: (keyof RubricDimensionMap)[] = [
      "usefulness",
      "trustworthiness",
      "specificity",
      "emotional_intelligence",
      "actionability",
      "decisiveness",
      "nuance",
      "after_effect",
    ];
    const present = new Set(RUBRIC_DIMENSIONS.map((d) => d.id));
    for (const id of required) {
      expect(present.has(id)).toBe(true, `Dimension "${id}" is missing from RUBRIC_DIMENSIONS`);
    }
  });

  it("all dimensions have non-empty label, description, and all 3 anchors", () => {
    for (const d of RUBRIC_DIMENSIONS) {
      expect(d.label.trim().length).toBeGreaterThan(0, `Dimension "${d.id}" has empty label`);
      expect(d.description.trim().length).toBeGreaterThan(0, `Dimension "${d.id}" has empty description`);
      expect(d.anchor_1.trim().length).toBeGreaterThan(10, `Dimension "${d.id}" has too-short anchor_1`);
      expect(d.anchor_3.trim().length).toBeGreaterThan(10, `Dimension "${d.id}" has too-short anchor_3`);
      expect(d.anchor_5.trim().length).toBeGreaterThan(10, `Dimension "${d.id}" has too-short anchor_5`);
    }
  });

  it("dimension ids are unique", () => {
    const ids = RUBRIC_DIMENSIONS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

// ── computeTotal ───────────────────────────────────────────────────────────

describe("computeTotal", () => {
  it("returns 5.00 when all dimensions are 5", () => {
    const scores: Record<string, number> = {
      usefulness: 5, trustworthiness: 5, specificity: 5, emotional_intelligence: 5,
      actionability: 5, decisiveness: 5, nuance: 5, after_effect: 5,
    };
    expect(computeTotal(scores)).toBe(5);
  });

  it("returns 1.00 when all dimensions are 1", () => {
    const scores: Record<string, number> = {
      usefulness: 1, trustworthiness: 1, specificity: 1, emotional_intelligence: 1,
      actionability: 1, decisiveness: 1, nuance: 1, after_effect: 1,
    };
    expect(computeTotal(scores)).toBe(1);
  });

  it("returns 3.00 for all 3s", () => {
    const scores: Record<string, number> = {
      usefulness: 3, trustworthiness: 3, specificity: 3, emotional_intelligence: 3,
      actionability: 3, decisiveness: 3, nuance: 3, after_effect: 3,
    };
    expect(computeTotal(scores)).toBe(3);
  });

  it("computes correct average for a mixed set", () => {
    // (5+1+5+1+5+1+5+1) / 8 = 24/8 = 3.00
    const scores: Record<string, number> = {
      usefulness: 5, trustworthiness: 1, specificity: 5, emotional_intelligence: 1,
      actionability: 5, decisiveness: 1, nuance: 5, after_effect: 1,
    };
    expect(computeTotal(scores)).toBe(3);
  });

  it("rounds to 2 decimal places", () => {
    // (4+3+4+3+4+3+4+3) / 8 = 28/8 = 3.5
    const scores: Record<string, number> = {
      usefulness: 4, trustworthiness: 3, specificity: 4, emotional_intelligence: 3,
      actionability: 4, decisiveness: 3, nuance: 4, after_effect: 3,
    };
    expect(computeTotal(scores)).toBe(3.5);
  });

  it("handles non-integer scores (consensus averages)", () => {
    // (4.5+3.5+4+3+5+2+4+3) / 8 = 29/8 = 3.625 → 3.63
    const scores: Record<string, number> = {
      usefulness: 4.5, trustworthiness: 3.5, specificity: 4, emotional_intelligence: 3,
      actionability: 5, decisiveness: 2, nuance: 4, after_effect: 3,
    };
    expect(computeTotal(scores)).toBe(3.63);
  });
});

// ── Judge prompt builders ──────────────────────────────────────────────────

describe("buildJudgeSystemPrompt", () => {
  it("includes all 8 dimension labels", () => {
    const prompt = buildJudgeSystemPrompt();
    for (const d of RUBRIC_DIMENSIONS) {
      expect(prompt).toContain(d.label);
    }
  });

  it("includes all 8 dimension ids in the JSON format spec", () => {
    const prompt = buildJudgeSystemPrompt();
    const dimIds = [
      "usefulness", "trustworthiness", "specificity", "emotional_intelligence",
      "actionability", "decisiveness", "nuance", "after_effect",
    ];
    for (const id of dimIds) {
      expect(prompt).toContain(`"${id}"`);
    }
  });

  it("includes the 1/3/5 scale explanation", () => {
    const prompt = buildJudgeSystemPrompt();
    expect(prompt).toContain("1");
    expect(prompt).toContain("3");
    expect(prompt).toContain("5");
    expect(prompt).toContain("fails entirely");
    expect(prompt).toContain("acceptable but generic");
    expect(prompt).toContain("distinctly better");
  });

  it("instructs the judge to return JSON only", () => {
    const prompt = buildJudgeSystemPrompt();
    expect(prompt).toContain("JSON");
    expect(prompt).toContain("judge_reasoning");
  });

  it("instructs the judge to be neutral", () => {
    const prompt = buildJudgeSystemPrompt();
    expect(prompt).toContain("neutral");
  });

  it("includes all 8 dimension anchor_1 texts", () => {
    const prompt = buildJudgeSystemPrompt();
    for (const d of RUBRIC_DIMENSIONS) {
      // Each anchor_1 starts with a unique phrase — check the first 20 chars
      expect(prompt).toContain(d.anchor_1.slice(0, 20));
    }
  });
});

describe("buildJudgeUserPrompt", () => {
  it("includes the prompt text", () => {
    const result = buildJudgeUserPrompt("Should I take the job?", "Yes, you should.");
    expect(result).toContain("Should I take the job?");
  });

  it("includes the output text", () => {
    const result = buildJudgeUserPrompt("Should I take the job?", "Yes, you should.");
    expect(result).toContain("Yes, you should.");
  });

  it("separates prompt from output clearly", () => {
    const result = buildJudgeUserPrompt("PROMPT_MARKER", "OUTPUT_MARKER");
    const promptIdx = result.indexOf("PROMPT_MARKER");
    const outputIdx = result.indexOf("OUTPUT_MARKER");
    expect(promptIdx).toBeGreaterThan(-1);
    expect(outputIdx).toBeGreaterThan(-1);
    expect(outputIdx).toBeGreaterThan(promptIdx);
  });
});

// ── Schema version ─────────────────────────────────────────────────────────

describe("COMPETITIVE_SCHEMA_VERSION", () => {
  it("is a semver string", () => {
    expect(COMPETITIVE_SCHEMA_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

// ── Domain coverage (integration-style fixture check) ─────────────────────

describe("domain balance", () => {
  it("each domain has prompts covering meaningfully different situations", () => {
    const domains: Domain[] = [
      "business_strategic",
      "relationship_interpersonal",
      "grief_loss_emotional",
      "health_ethics_values",
      "career_financial",
    ];

    for (const domain of domains) {
      const fixtures = getFixturesByDomain(domain);
      expect(fixtures).toHaveLength(3);

      // Prompts within a domain should not be near-duplicates
      // (rough check: no two prompts share the first 40 chars)
      const prefixes = fixtures.map((f) => f.prompt.slice(0, 40).toLowerCase());
      const unique = new Set(prefixes);
      expect(unique.size).toBe(3,
        `Domain "${domain}" has near-duplicate prompts (same first 40 chars)`);
    }
  });

  it("prompts are not biased toward RESONANCE-style outputs (no template-echo phrases)", () => {
    const resonanceLeakPhrases = [
      "what does this mean for you",
      "here is your decision",
      "the answer is clear",
      "based on the evidence",
    ];

    for (const f of COMPETITIVE_FIXTURES) {
      const lower = f.prompt.toLowerCase();
      for (const phrase of resonanceLeakPhrases) {
        expect(lower).not.toContain(phrase,
          `Fixture "${f.id}" prompt appears to favor RESONANCE output style: "${phrase}"`);
      }
    }
  });
});
