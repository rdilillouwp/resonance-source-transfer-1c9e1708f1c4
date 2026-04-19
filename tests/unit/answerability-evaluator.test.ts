/**
 * Unit tests for answerability-evaluator (task #772).
 *
 * Cases tagged with the expected band (low|qualified|strong) so the
 * downstream validation task can re-run them.
 */

import { describe, test, expect } from "vitest";
import {
  evaluateAnswerability,
  type AnswerabilityInputs,
} from "../../server/lib/runtime/output/answerability-evaluator";

function baseInputs(overrides: Partial<AnswerabilityInputs> = {}): AnswerabilityInputs {
  return {
    groundingCoverageRatio: 0.7,
    strongGroundingRatio: 0.6,
    verificationFailures: 0,
    criticalUnverified: 0,
    contradictionSeverity: "none",
    missingCriticalInputs: [],
    conclusionStability: "stable",
    externalEvidenceRequiredAndMissing: false,
    ...overrides,
  };
}

describe("evaluateAnswerability — banding rules", () => {
  test("STRONG: well-grounded, stable, no contradictions → strong", () => {
    const r = evaluateAnswerability(baseInputs());
    expect(r.band).toBe("strong");
    expect(r.supportSignals.length).toBeGreaterThan(0);
    expect(r.weaknessSignals).toEqual([]);
  });

  test("QUALIFIED: partial grounding with minor tension → qualified", () => {
    const r = evaluateAnswerability(
      baseInputs({
        strongGroundingRatio: 0.4,
        groundingCoverageRatio: 0.5,
        contradictionSeverity: "minor",
      }),
    );
    expect(r.band).toBe("qualified");
    expect(r.weaknessSignals.length).toBeGreaterThan(0);
  });

  test("QUALIFIED: thin evidence with stable conclusion → qualified (not low)", () => {
    const r = evaluateAnswerability(
      baseInputs({
        strongGroundingRatio: 0.2,
        groundingCoverageRatio: 0.4,
        conclusionStability: "stable",
      }),
    );
    expect(r.band).toBe("qualified");
  });

  test("LOW: blocking contradiction → low + blockedConclusion", () => {
    const r = evaluateAnswerability(
      baseInputs({ contradictionSeverity: "blocking" }),
    );
    expect(r.band).toBe("low");
    expect(r.blockedConclusion).toBeTruthy();
  });

  test("LOW: critical verification failure with no offsetting strong grounding", () => {
    const r = evaluateAnswerability(
      baseInputs({
        verificationFailures: 1,
        strongGroundingRatio: 0.1,
      }),
    );
    expect(r.band).toBe("low");
  });

  test("LOW: external evidence required but missing AND no strong grounding", () => {
    const r = evaluateAnswerability(
      baseInputs({
        externalEvidenceRequiredAndMissing: true,
        strongGroundingRatio: 0.0,
      }),
    );
    expect(r.band).toBe("low");
  });

  test("LOW: unstable conclusion with thin evidence", () => {
    const r = evaluateAnswerability(
      baseInputs({
        conclusionStability: "unstable",
        groundingCoverageRatio: 0.1,
        strongGroundingRatio: 0.0,
      }),
    );
    expect(r.band).toBe("low");
  });

  test("QUALIFIED: critical unverified assumption demotes from strong", () => {
    const r = evaluateAnswerability(
      baseInputs({
        criticalUnverified: 1,
      }),
    );
    expect(r.band).toBe("qualified");
  });
});

describe("evaluateAnswerability — public-safe outputs", () => {
  test("missing inputs are sanitized, deduped, and capped", () => {
    const r = evaluateAnswerability(
      baseInputs({
        missingCriticalInputs: [
          "  cash on hand  ",
          "Cash On Hand",
          "monthly burn rate",
          "monthly burn rate",
          "x".repeat(500),
          "",
          "   ",
          "another input 1",
          "another input 2",
          "another input 3",
          "another input 4",
          "another input 5",
          "another input 6",
        ],
      }),
    );
    expect(r.missingInputs.length).toBeLessThanOrEqual(8);
    // Dedupes case-insensitively.
    expect(
      r.missingInputs.filter(s => s.toLowerCase() === "cash on hand").length,
    ).toBe(1);
    // Truncates long entries.
    expect(r.missingInputs.every(s => s.length <= 160)).toBe(true);
    // Drops empty entries.
    expect(r.missingInputs.every(s => s.trim().length > 0)).toBe(true);
  });

  test("no raw numeric scores leak into signal strings", () => {
    const r = evaluateAnswerability(
      baseInputs({
        strongGroundingRatio: 0.42,
        groundingCoverageRatio: 0.73,
      }),
    );
    const all = [...r.supportSignals, ...r.weaknessSignals, ...(r.missingInputs)];
    for (const s of all) {
      expect(s).not.toMatch(/0\.\d+/);
      expect(s).not.toMatch(/\bratio\b/i);
    }
  });
});

// Tagged corpus mappings — used by the validation re-run in the downstream task.
describe("evaluateAnswerability — benchmark corpus tags", () => {
  test("BM-01 lost-largest-client → qualified (clear constraints, missing cash inputs)", () => {
    const r = evaluateAnswerability(
      baseInputs({
        strongGroundingRatio: 0.45,
        groundingCoverageRatio: 0.55,
        missingCriticalInputs: ["cash on hand", "monthly burn", "client exit reason"],
      }),
    );
    expect(r.band).toBe("qualified");
  });

  test("BM-04 microservices cascading failure → strong (textbook, well-grounded)", () => {
    const r = evaluateAnswerability(
      baseInputs({
        strongGroundingRatio: 0.7,
        groundingCoverageRatio: 0.85,
      }),
    );
    expect(r.band).toBe("strong");
  });

  test("BM-02 yes/no Austin → low (no inputs to ground anything)", () => {
    const r = evaluateAnswerability(
      baseInputs({
        strongGroundingRatio: 0.0,
        groundingCoverageRatio: 0.0,
        conclusionStability: "unstable",
        missingCriticalInputs: [
          "why considering the move",
          "what's being left behind",
          "what's being moved toward",
          "reversibility",
          "current location",
        ],
      }),
    );
    expect(r.band).toBe("low");
  });
});
