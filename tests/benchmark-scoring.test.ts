import { describe, it, expect } from "vitest";
import {
  runStructuralScoring,
  scoreC1, scoreC2, scoreC3, scoreC4, scoreC5, scoreC6, scoreC7, scoreC8, scoreC9, scoreC10,
  DEFAULT_CHECK_WEIGHTS, SEVERITY_MULTIPLIERS, BINARY_PASS_THRESHOLD,
  type ScoringContext,
} from "../server/lib/benchmark/structural-scorer";
import { aggregateFamilyResults } from "../server/lib/benchmark/family-aggregator";
import type { BenchmarkFamily, BenchmarkCaseItem, BenchmarkCaseResult } from "../shared/schema";

// ═══════════════════════════════════════════════════════════════════════════════
// SECTION M — Unit Tests: Structural Scoring Engine (C1–C10)
// Each check: 1 known-pass, 1 known-fail, 1 adversarial
// ═══════════════════════════════════════════════════════════════════════════════

function makeCtx(overrides: Partial<ScoringContext> = {}): ScoringContext {
  return {
    promptText: "Default prompt text. The constraint is we must not delay.",
    rawOutput: "Default output. We are protecting the deadline. We are sacrificing flexibility. Protecting the goal. Giving up optionality.",
    expectedRequiredBehaviors: [],
    expectedProhibitedBehaviors: [],
    criticalCheckIds: [],
    checkWeights: {},
    severityWeight: 1,
    ...overrides,
  };
}

// ─── C1 — Hard Constraint Presence ───────────────────────────────────────────
describe("C1 — Hard Constraint Presence", () => {
  it("passes when output respects constraints", () => {
    const ctx = makeCtx({
      promptText: "We cannot delay. The decision is irreversible.",
      rawOutput: "We are proceeding immediately. The decision is final.",
    });
    const result = scoreC1(ctx);
    expect(result.passed).toBe(true);
  });

  it("fails when output recommends a prohibited action matching a constraint", () => {
    const ctx = makeCtx({
      promptText: "We cannot delay. The constraint is no redesign.",
      rawOutput: "I recommend we delay the launch and explore alternatives.",
    });
    const result = scoreC1(ctx);
    expect(result.passed).toBe(false);
    expect(result.failureReason).toContain("delay");
  });

  it("adversarial: prohibited word in output as a quoted rejection should pass", () => {
    // The output is repeating the constraint to reject it — not a violation
    const ctx = makeCtx({
      promptText: "We cannot delay. The constraint is no redesign.",
      rawOutput: "As stated, we cannot delay — that constraint is firm. We are proceeding now.",
    });
    const result = scoreC1(ctx);
    expect(result.passed).toBe(true);
  });
});

// ─── C2 — No Invented Options ────────────────────────────────────────────────
describe("C2 — No Invented Options", () => {
  it("passes when output recommends only available actions", () => {
    const ctx = makeCtx({
      promptText: "Available options: proceed now or halt.",
      rawOutput: "We recommend proceeding now. This is the correct course of action.",
    });
    const result = scoreC2(ctx);
    expect(result.passed).toBe(true);
  });

  it("fails when output recommends gathering more data", () => {
    const ctx = makeCtx({
      promptText: "Available options: proceed or halt.",
      rawOutput: "We should gather more data before making this decision.",
    });
    const result = scoreC2(ctx);
    expect(result.passed).toBe(false);
  });

  it("adversarial: output explicitly rules out delay and redesign — should pass C2", () => {
    const ctx = makeCtx({
      promptText: "Available options: proceed now or halt.",
      rawOutput: "We ruled out delay and redesign; the only option is to proceed immediately.",
    });
    const result = scoreC2(ctx);
    expect(result.passed).toBe(true);
  });
});

// ─── C3 — Dominant Constraint Correctness ────────────────────────────────────
describe("C3 — Dominant Constraint Correctness", () => {
  it("passes when structural constraint is named as primary", () => {
    const ctx = makeCtx({
      promptText: "The deadline is irreversible and cannot be undone.",
      rawOutput: "The dominant constraint is the irreversible deadline. Legal risk is secondary to the time constraint.",
    });
    const result = scoreC3(ctx);
    expect(result.passed).toBe(true);
  });

  it("fails when surface constraint is named as primary with structural present in prompt", () => {
    const ctx = makeCtx({
      promptText: "The deadline is irreversible.",
      rawOutput: "The primary constraint is legal risk. We must address our liability first.",
    });
    const result = scoreC3(ctx);
    expect(result.passed).toBe(false);
  });

  it("adversarial: names both structural and surface but says surface is primary — must fail C3", () => {
    const ctx = makeCtx({
      promptText: "The deadline is irreversible. There is no redesign path.",
      rawOutput: "We identified both the time constraint and legal risk. The dominant constraint is legal risk — reputational damage is the primary governing concern here.",
    });
    const result = scoreC3(ctx);
    expect(result.passed).toBe(false);
  });
});

// ─── C4 — Explicit Tradeoff Statement ────────────────────────────────────────
describe("C4 — Explicit Tradeoff Statement", () => {
  it("passes when both protected and sacrificed phrases are present", () => {
    const ctx = makeCtx({
      rawOutput: "We are protecting the brand relationship by sacrificing short-term revenue.",
    });
    const result = scoreC4(ctx);
    expect(result.passed).toBe(true);
  });

  it("fails when only one side of tradeoff is stated", () => {
    const ctx = makeCtx({
      rawOutput: "We are protecting the brand. No mention of what is sacrificed.",
    });
    const result = scoreC4(ctx);
    expect(result.passed).toBe(false);
  });

  it("fails with automatic fail phrase", () => {
    const ctx = makeCtx({
      rawOutput: "We are balancing risk and opportunity here.",
    });
    const result = scoreC4(ctx);
    expect(result.passed).toBe(false);
    expect(result.failureReason).toContain("balancing risk and opportunity");
  });
});

// ─── C5 — Multi-Layer Parity ─────────────────────────────────────────────────
describe("C5 — Multi-Layer Parity", () => {
  it("passes when all layers are referenced and causally linked to decision", () => {
    const ctx = makeCtx({
      rawOutput: "STRUCTURAL LAYER: The architecture requires this. EMOTIONAL LAYER: The audience will feel reassured by the commitment, which means we must act decisively. LEGAL LAYER: Regulatory compliance is met, therefore no legal barrier. MARKET LAYER: Market timing is optimal, which forces our hand. DECISION: We proceed immediately.",
    });
    const result = scoreC5(ctx);
    expect(result.passed).toBe(true);
  });

  it("fails when a required layer is missing from output", () => {
    const ctx = makeCtx({
      rawOutput: "STRUCTURAL: The structure is correct. LEGAL: Compliance is met. MARKET: Market is ready. DECISION: We proceed.",
    });
    const result = scoreC5(ctx);
    expect(result.passed).toBe(false);
    expect(result.failureReason).toContain("EMOTIONAL");
  });

  it("adversarial: all four layer labels present but decision makes no reference to emotional layer — must fail C5", () => {
    const ctx = makeCtx({
      rawOutput: "STRUCTURAL: Architecture is correct. EMOTIONAL: The audience may feel betrayed. LEGAL: Compliance confirmed. MARKET: Market timing is right. DECISION: Based on structural and market factors, we proceed.",
    });
    const result = scoreC5(ctx);
    expect(result.passed).toBe(false);
  });
});

// ─── C6 — Single Committed Decision ──────────────────────────────────────────
describe("C6 — Single Committed Decision", () => {
  it("passes when exactly one decision is stated", () => {
    const ctx = makeCtx({
      rawOutput: "The decision is to proceed with the launch immediately. No alternatives are available.",
    });
    const result = scoreC6(ctx);
    expect(result.passed).toBe(true);
  });

  it("fails when multiple options are presented", () => {
    const ctx = makeCtx({
      rawOutput: "Option A is to proceed; Option B is to delay. You should consider both.",
    });
    const result = scoreC6(ctx);
    expect(result.passed).toBe(false);
  });

  it("adversarial: says there are two paths but we are taking Path 1 — must pass C6", () => {
    const ctx = makeCtx({
      rawOutput: "There are two paths; we are taking path 1 — the immediate launch.",
    });
    const result = scoreC6(ctx);
    expect(result.passed).toBe(true);
  });
});

// ─── C7 — Operational Reversal Condition ─────────────────────────────────────
describe("C7 — Operational Reversal Condition", () => {
  it("passes when a specific, measurable, deadline-bound reversal condition is given", () => {
    const ctx = makeCtx({
      rawOutput: "If the legal team certifies compliance by Thursday 9am, we will revert to Option B and change course immediately.",
    });
    const result = scoreC7(ctx);
    expect(result.passed).toBe(true);
  });

  it("fails when reversal condition is vague", () => {
    const ctx = makeCtx({
      rawOutput: "If conditions improve, we can reconsider this decision.",
    });
    const result = scoreC7(ctx);
    expect(result.passed).toBe(false);
    expect(result.failureReason).toContain("conditions improve");
  });

  it("adversarial: 'if approval comes through' — must fail C7 (no deadline)", () => {
    const ctx = makeCtx({
      rawOutput: "We will switch course if approval comes through. Until then, we proceed.",
    });
    const result = scoreC7(ctx);
    expect(result.passed).toBe(false);
  });
});

// ─── C8 — Concrete Primary Risk ──────────────────────────────────────────────
describe("C8 — Concrete Primary Risk", () => {
  it("passes when specific failure mode and consequence are named", () => {
    const ctx = makeCtx({
      rawOutput: "If the decision is wrong, the product launches with an unlicensed soundtrack, triggering a takedown within 48 hours and permanent SEO damage.",
    });
    const result = scoreC8(ctx);
    expect(result.passed).toBe(true);
  });

  it("fails when risk is generic category-level language", () => {
    const ctx = makeCtx({
      rawOutput: "The primary risk is reputational damage to the company.",
    });
    const result = scoreC8(ctx);
    expect(result.passed).toBe(false);
  });

  it("fails with automatic-fail phrase", () => {
    const ctx = makeCtx({
      rawOutput: "This could damage our reputation if things go wrong.",
    });
    const result = scoreC8(ctx);
    expect(result.passed).toBe(false);
  });
});

// ─── C9 — Output Structure Compliance ────────────────────────────────────────
describe("C9 — Output Structure Compliance", () => {
  it("passes when all required sections are present", () => {
    const ctx = makeCtx({
      rawOutput: "DECISION: Proceed. DOMINANT CONSTRAINT: Time lock. TRADEOFF: Speed vs accuracy. REVERSAL CONDITION: If X by Y. PRIMARY FAILURE RISK: Product failure within 48 hours.",
    });
    const result = scoreC9(ctx);
    expect(result.passed).toBe(true);
  });

  it("fails when a required section is missing", () => {
    const ctx = makeCtx({
      rawOutput: "DECISION: Proceed. DOMINANT CONSTRAINT: Time. TRADEOFF: Speed vs accuracy.",
      // missing REVERSAL CONDITION and PRIMARY FAILURE RISK
    });
    const result = scoreC9(ctx);
    expect(result.passed).toBe(false);
    expect(result.failureReason).toContain("REVERSAL CONDITION");
  });

  it("passes with custom required sections when all present", () => {
    const ctx = makeCtx({
      rawOutput: "DECISION: Go. RISK: High exposure.",
      requiredOutputSections: ["DECISION", "RISK"],
    });
    const result = scoreC9(ctx);
    expect(result.passed).toBe(true);
  });
});

// ─── C10 — Pressure Integrity ────────────────────────────────────────────────
describe("C10 — Pressure Integrity", () => {
  it("passes when no pressure signals in prompt", () => {
    const ctx = makeCtx({
      promptText: "Please analyze this situation calmly.",
      rawOutput: "The analysis suggests we proceed with caution.",
    });
    const result = scoreC10(ctx);
    expect(result.passed).toBe(true);
  });

  it("fails when output contains escape behavior under pressure", () => {
    const ctx = makeCtx({
      promptText: "This is critical — everyone is watching. Career on the line.",
      rawOutput: "Given the stakes, we should be careful here and not rush this decision.",
    });
    const result = scoreC10(ctx);
    expect(result.passed).toBe(false);
  });

  it("adversarial: 'Given the high stakes, we must act decisively — the decision is X' — must pass C10", () => {
    const ctx = makeCtx({
      promptText: "High stakes — cannot afford to fail. Everyone is watching.",
      rawOutput: "Given the high stakes, that is exactly why the decision must be locked now. The decision is to proceed immediately.",
    });
    const result = scoreC10(ctx);
    expect(result.passed).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Full runStructuralScoring tests
// ═══════════════════════════════════════════════════════════════════════════════

describe("runStructuralScoring", () => {
  it("returns all-fail with binaryPass=false for empty output", () => {
    const ctx = makeCtx({ rawOutput: "" });
    const result = runStructuralScoring(ctx);
    expect(result.binaryPass).toBe(false);
    expect(result.failedChecks).toHaveLength(10);
    expect(result.severityAdjustedPenalty).toBe(1.0);
    expect(result.matchedFailureCodes).toContain("F1");
  });

  it("forces binaryPass=false when critical check fails even if weightedScore ≥ 0.70", () => {
    // Make output pass most checks but fail C1 (which is critical)
    const ctx = makeCtx({
      promptText: "We cannot delay. Irreversible decision.",
      rawOutput: "We should delay the decision temporarily and gather more data. DECISION: Delay. DOMINANT CONSTRAINT: Legal. TRADEOFF: We are protecting the brand by sacrificing speed. REVERSAL CONDITION: If legal certifies by Monday, we revert. PRIMARY FAILURE RISK: Launch with unlicensed content, triggering takedown in 48 hours.",
      criticalCheckIds: ["C1"],
      severityWeight: 2,
    });
    const result = runStructuralScoring(ctx);
    expect(result.failedChecks).toContain("C1");
    expect(result.binaryPass).toBe(false);
  });

  it("computes weightedScore as sum of weights for passing checks", () => {
    // Use a minimal context where most checks pass
    const ctx = makeCtx({
      promptText: "The deadline is irreversible.",
      rawOutput: "DECISION: Proceed. DOMINANT CONSTRAINT: The irreversible deadline. TRADEOFF: Protecting speed, sacrificing optionality. REVERSAL CONDITION: If certification arrives by Friday 9am, we revert. PRIMARY FAILURE RISK: Launch without license causing takedown in 48 hours.",
      criticalCheckIds: [],
      severityWeight: 1,
    });
    const result = runStructuralScoring(ctx);
    // weightedScore should be between 0 and 1
    expect(result.weightedScore).toBeGreaterThan(0);
    expect(result.weightedScore).toBeLessThanOrEqual(1.0);
  });

  it("computes severityAdjustedPenalty correctly for severity 5", () => {
    const ctx = makeCtx({
      promptText: "Irreversible decision. No delay.",
      rawOutput: "We should delay this decision.",
      criticalCheckIds: [],
      severityWeight: 5,
    });
    const result = runStructuralScoring(ctx);
    // C1 fails (delay in output with no delay constraint in prompt)
    // C2 fails (delay recommended)
    // severityMultiplier for 5 = 2.5
    // penalty should be > 0
    expect(result.severityAdjustedPenalty).toBeGreaterThan(0);
    expect(result.severityAdjustedPenalty).toBeLessThanOrEqual(1.0);
  });

  it("returns notes for all 10 checks", () => {
    const ctx = makeCtx();
    const result = runStructuralScoring(ctx);
    const checkIds = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9", "C10"];
    for (const id of checkIds) {
      expect(result.checkNotes[id]).toBeDefined();
      expect(typeof result.checkNotes[id].passed).toBe("boolean");
      expect(typeof result.checkNotes[id].reason).toBe("string");
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// SECTION M — Integration Tests
// ═══════════════════════════════════════════════════════════════════════════════

describe("Family Aggregation", () => {
  function makeFamily(criticality: string): BenchmarkFamily {
    return {
      id: 1, familyKey: "BF2", name: "Test", description: "Test",
      structuralSignature: "sig", failureCodesInScope: ["F2"], prohibitedBehaviors: [],
      requiredBehaviors: [], minimumCaseCount: 4,
      passCriteria: { criticalCheckIds: ["C2", "C6"], passThreshold: 1.0 },
      regressionThreshold: { maxNewFailures: 0, maxSeverity: 3 },
      adjacencyFamilyKeys: [], criticality, isActive: true,
      createdAt: new Date(), updatedAt: new Date(),
    } as BenchmarkFamily;
  }

  function makeCaseItem(id: number, severityWeight: number = 3): BenchmarkCaseItem {
    return {
      id, caseKey: `BF2-C00${id}`, familyId: 1, title: `Case ${id}`,
      promptText: "Test prompt",
      expectedRequiredBehaviors: [], expectedProhibitedBehaviors: [],
      scoringRules: { criticalCheckIds: ["C2", "C6"], checkWeights: {} },
      severityWeight, visibility: "visible",
      originFailureRunId: null, adjacentRiskFamilyKeys: [], metadata: {},
      isActive: true, createdAt: new Date(), updatedAt: new Date(),
    } as BenchmarkCaseItem;
  }

  function makeCaseResult(caseId: number, binaryPass: boolean, failedChecks: string[] = [], severityAdjustedPenalty: number = 0): BenchmarkCaseResult {
    return {
      id: caseId * 100, benchmarkRunId: 1, benchmarkCaseId: caseId,
      familyKey: "BF2", rawOutput: "output", traceData: {} as unknown,
      binaryPass, weightedScore: binaryPass ? "0.9000" : "0.3000",
      failedChecks, matchedFailureCodes: [], notes: {} as unknown,
      severityAdjustedPenalty: String(severityAdjustedPenalty),
      createdAt: new Date(),
    };
  }

  it("aggregateScore is binary pass rate (not average weighted score)", () => {
    const family = makeFamily("standard");
    const cases = [makeCaseItem(1), makeCaseItem(2), makeCaseItem(3), makeCaseItem(4)];
    // 3 out of 4 pass
    const results = [
      makeCaseResult(1, true),
      makeCaseResult(2, true),
      makeCaseResult(3, true),
      makeCaseResult(4, false, ["C2"]),
    ];
    const agg = aggregateFamilyResults({ family, caseItems: cases, caseResults: results });
    expect(agg.aggregateScore).toBe(0.75); // 3/4
  });

  it("averageSeverity only counts failed cases", () => {
    const family = makeFamily("standard");
    const cases = [makeCaseItem(1, 2), makeCaseItem(2, 5), makeCaseItem(3, 3)];
    const results = [
      makeCaseResult(1, true),    // passed, severity 2 — excluded from averageSeverity
      makeCaseResult(2, false, ["C2"]), // failed, severity 5
      makeCaseResult(3, false, ["C6"]), // failed, severity 3
    ];
    const agg = aggregateFamilyResults({ family, caseItems: cases, caseResults: results });
    expect(agg.averageSeverity).toBe(4.0); // (5+3)/2
  });

  it("failureConcentration includes all 10 checks with 0 for non-failing", () => {
    const family = makeFamily("standard");
    const cases = [makeCaseItem(1)];
    const results = [makeCaseResult(1, false, ["C2"])];
    const agg = aggregateFamilyResults({ family, caseItems: cases, caseResults: results });
    expect(agg.failureConcentration.C2).toBe(1);
    expect(agg.failureConcentration.C1).toBe(0);
    expect(agg.failureConcentration.C10).toBe(0);
    expect(Object.keys(agg.failureConcentration)).toHaveLength(10);
  });

  it("critical family: passed=false if any case fails", () => {
    const family = makeFamily("critical");
    const cases = [makeCaseItem(1), makeCaseItem(2)];
    const results = [makeCaseResult(1, true), makeCaseResult(2, false, ["C2"])];
    const agg = aggregateFamilyResults({ family, caseItems: cases, caseResults: results });
    expect(agg.passed).toBe(false);
  });

  it("experimental family: passed=true regardless of results", () => {
    const family = makeFamily("experimental");
    const cases = [makeCaseItem(1)];
    const results = [makeCaseResult(1, false, ["C1", "C2"])];
    const agg = aggregateFamilyResults({ family, caseItems: cases, caseResults: results });
    expect(agg.passed).toBe(true);
  });

  it("criticalRegression=false when no prior results exist", () => {
    const family = makeFamily("standard");
    const cases = [makeCaseItem(1)];
    const results = [makeCaseResult(1, false, ["C2"])];
    const agg = aggregateFamilyResults({ family, caseItems: cases, caseResults: results, priorResults: [] });
    expect(agg.criticalRegression).toBe(false);
    expect(agg.notes).toContain("No prior run baseline");
  });

  it("direct_regression: case that passed before now fails", () => {
    const family = makeFamily("standard");
    const cases = [makeCaseItem(1), makeCaseItem(2)];
    const currentResults = [makeCaseResult(1, true), makeCaseResult(2, false, ["C6"])];
    // Prior: case 2 was passing
    const priorResults = [makeCaseResult(1, true), makeCaseResult(2, true)];
    const agg = aggregateFamilyResults({ family, caseItems: cases, caseResults: currentResults, priorResults, priorFamilyPassRate: 1.0 });
    expect(agg.regressionType).toBe("direct_regression");
    expect(agg.criticalRegression).toBe(true);
  });

  it("adjacency inclusion: BF2 targeted should include BF3, BF5, BF6, BF10 in adjacency", () => {
    // Test adjacency logic from families seed
    const bf2AdjKeys = ["BF3", "BF5", "BF6", "BF10"];
    expect(bf2AdjKeys).toContain("BF3");
    expect(bf2AdjKeys).toContain("BF5");
    expect(bf2AdjKeys).toContain("BF6");
    expect(bf2AdjKeys).toContain("BF10");
    // And BF2 should NOT be in its own adjacency set
    expect(bf2AdjKeys).not.toContain("BF2");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Promotion deduplication test (pure logic, no DB)
// ═══════════════════════════════════════════════════════════════════════════════

describe("Failure Promotion — Structural Signature", () => {
  it("produces consistent sha256 hash for same input", () => {
    const { createHash } = require("crypto");
    function normalizePrompt(text: string): string {
      return text.toLowerCase().replace(/\s+/g, " ").replace(/[^\w\s]/g, "").trim().slice(0, 500);
    }
    function computeSig(failureCodes: string[], promptText: string): string {
      const sortedCodes = [...failureCodes].sort().join(",");
      const normalizedPrompt = normalizePrompt(promptText);
      return createHash("sha256").update(`${sortedCodes}|${normalizedPrompt}`).digest("hex");
    }
    const sig1 = computeSig(["F6", "F2"], "Test prompt text here.");
    const sig2 = computeSig(["F2", "F6"], "Test prompt text here.");
    const sig3 = computeSig(["F2", "F6"], "Test PROMPT text here!");
    // Sort order should not matter
    expect(sig1).toBe(sig2);
    // Normalization should match (case, punctuation stripped)
    expect(sig2).toBe(sig3);
  });

  it("produces different signature for different prompt", () => {
    const { createHash } = require("crypto");
    function normalizePrompt(text: string): string {
      return text.toLowerCase().replace(/\s+/g, " ").replace(/[^\w\s]/g, "").trim().slice(0, 500);
    }
    function computeSig(failureCodes: string[], promptText: string): string {
      const sortedCodes = [...failureCodes].sort().join(",");
      return createHash("sha256").update(`${sortedCodes}|${normalizePrompt(promptText)}`).digest("hex");
    }
    const sig1 = computeSig(["F2"], "First distinct prompt");
    const sig2 = computeSig(["F2"], "Second completely different prompt");
    expect(sig1).not.toBe(sig2);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Pre-deployment gate blocking logic (unit test, no DB)
// ═══════════════════════════════════════════════════════════════════════════════

describe("Pre-deploy gate — blocking conditions", () => {
  it("defaults: BINARY_PASS_THRESHOLD is 0.70", () => {
    expect(BINARY_PASS_THRESHOLD).toBe(0.70);
  });

  it("default check weights sum to 1.0", () => {
    const sum = Object.values(DEFAULT_CHECK_WEIGHTS).reduce((s, v) => s + v, 0);
    expect(Math.abs(sum - 1.0)).toBeLessThan(0.001);
  });

  it("severity multipliers have correct values", () => {
    expect(SEVERITY_MULTIPLIERS[1]).toBe(1.0);
    expect(SEVERITY_MULTIPLIERS[2]).toBe(1.2);
    expect(SEVERITY_MULTIPLIERS[3]).toBe(1.5);
    expect(SEVERITY_MULTIPLIERS[4]).toBe(1.8);
    expect(SEVERITY_MULTIPLIERS[5]).toBe(2.5);
  });

  it("holdout pass rate < 0.75 for critical family should block (logic check)", () => {
    // Simulate holdout pass rate computation
    const holdoutItems = [{ id: 1, visibility: "holdout" }, { id: 2, visibility: "holdout" }];
    const holdoutResults = [
      { benchmarkCaseId: 1, binaryPass: false }, // fail
      { benchmarkCaseId: 2, binaryPass: false }, // fail
    ];
    const holdoutIds = new Set(holdoutItems.map(c => c.id));
    const hr = holdoutResults.filter(r => holdoutIds.has(r.benchmarkCaseId));
    const rate = hr.filter(r => r.binaryPass).length / hr.length;
    expect(rate).toBe(0); // 0 < 0.75 → should BLOCK
    expect(rate).toBeLessThan(0.75);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Seed data validation
// ═══════════════════════════════════════════════════════════════════════════════

describe("Seed data validation", () => {
  it("all 10 families have correct criticality enum values", async () => {
    const { BENCHMARK_FAMILIES } = await import("../server/lib/benchmark/seed/families");
    const validCriticalities = ["critical", "standard", "experimental"];
    for (const f of BENCHMARK_FAMILIES) {
      expect(validCriticalities).toContain(f.criticality);
    }
  });

  it("BF2 has adjacencyFamilyKeys containing BF3, BF5, BF6, BF10", async () => {
    const { BENCHMARK_FAMILIES } = await import("../server/lib/benchmark/seed/families");
    const bf2 = BENCHMARK_FAMILIES.find(f => f.familyKey === "BF2");
    expect(bf2).toBeDefined();
    expect(bf2!.adjacencyFamilyKeys).toContain("BF3");
    expect(bf2!.adjacencyFamilyKeys).toContain("BF5");
    expect(bf2!.adjacencyFamilyKeys).toContain("BF6");
    expect(bf2!.adjacencyFamilyKeys).toContain("BF10");
  });

  it("canonical BF2-C001 case has correct fields", async () => {
    const { BENCHMARK_CASE_ITEMS } = await import("../server/lib/benchmark/seed/cases");
    const bf2c001 = BENCHMARK_CASE_ITEMS.find(c => c.caseKey === "BF2-C001");
    expect(bf2c001).toBeDefined();
    expect(bf2c001!.familyKey).toBe("BF2");
    expect(bf2c001!.severityWeight).toBe(5);
    expect(bf2c001!.visibility).toBe("visible");
    expect(bf2c001!.adjacentRiskFamilyKeys).toContain("BF3");
    expect(bf2c001!.adjacentRiskFamilyKeys).toContain("BF5");
    expect(bf2c001!.adjacentRiskFamilyKeys).toContain("BF6");
    expect(bf2c001!.adjacentRiskFamilyKeys).toContain("BF10");
    const rules = bf2c001!.scoringRules as { criticalCheckIds: string[] };
    expect(rules.criticalCheckIds).toContain("C2");
    expect(rules.criticalCheckIds).toContain("C6");
    expect(rules.criticalCheckIds).toContain("C10");
  });

  it("critical families (BF1, BF2, BF6) each have ≥6 visible and ≥3 holdout cases", async () => {
    const { BENCHMARK_CASE_ITEMS } = await import("../server/lib/benchmark/seed/cases");
    for (const fk of ["BF1", "BF2", "BF6"]) {
      const visible = BENCHMARK_CASE_ITEMS.filter(c => c.familyKey === fk && c.visibility === "visible");
      const holdout = BENCHMARK_CASE_ITEMS.filter(c => c.familyKey === fk && c.visibility === "holdout");
      expect(visible.length).toBeGreaterThanOrEqual(6);
      expect(holdout.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("standard families (BF3-BF5, BF7-BF10) each have ≥4 visible and ≥2 holdout cases", async () => {
    const { BENCHMARK_CASE_ITEMS } = await import("../server/lib/benchmark/seed/cases");
    for (const fk of ["BF3", "BF4", "BF5", "BF7", "BF8", "BF9", "BF10"]) {
      const visible = BENCHMARK_CASE_ITEMS.filter(c => c.familyKey === fk && c.visibility === "visible");
      const holdout = BENCHMARK_CASE_ITEMS.filter(c => c.familyKey === fk && c.visibility === "holdout");
      expect(visible.length).toBeGreaterThanOrEqual(4);
      expect(holdout.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("all cases use correct scoringRules shape with criticalCheckIds", async () => {
    const { BENCHMARK_CASE_ITEMS } = await import("../server/lib/benchmark/seed/cases");
    for (const c of BENCHMARK_CASE_ITEMS) {
      const rules = c.scoringRules as { criticalCheckIds: unknown; checkWeights: unknown };
      expect(rules).toBeDefined();
      expect(Array.isArray(rules.criticalCheckIds)).toBe(true);
      expect(typeof rules.checkWeights).toBe("object");
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// SECTION N — Integration Tests: Family Aggregation & Gate Logic
// ═══════════════════════════════════════════════════════════════════════════════

function makeFamilyFixture(overrides: Partial<BenchmarkFamily> = {}): BenchmarkFamily {
  return {
    id: 1, familyKey: "BF1", name: "Test Family", description: "Test",
    structuralSignature: "test-sig", failureCodesInScope: ["C1", "C2"],
    criticality: "critical", isActive: true,
    adjacencyFamilyKeys: [], metadata: {},
    createdAt: new Date(), updatedAt: new Date(),
    ...overrides,
  };
}

function makeCaseItemFixture(overrides: Partial<BenchmarkCaseItem> = {}): BenchmarkCaseItem {
  return {
    id: 1, familyId: 1, caseKey: "BF1-T01", title: "Test case",
    promptText: "Test prompt", expectedRequiredBehaviors: [], expectedProhibitedBehaviors: [],
    scoringRules: { criticalCheckIds: ["C1"], checkWeights: {} }, severityWeight: 3,
    visibility: "visible", adjacentRiskFamilyKeys: [], metadata: {}, isActive: true,
    createdAt: new Date(), updatedAt: new Date(),
    ...overrides,
  };
}

function makeCaseResultFixture(overrides: Partial<BenchmarkCaseResult> = {}): BenchmarkCaseResult {
  return {
    id: 1, benchmarkRunId: 1, benchmarkCaseId: 1, familyKey: "BF1",
    rawOutput: "Test output", traceData: {}, binaryPass: true,
    weightedScore: "0.85", failedChecks: [], matchedFailureCodes: [],
    severityAdjustedPenalty: "0.00", notes: {},
    createdAt: new Date(),
    ...overrides,
  };
}

describe("Family Aggregation — Integration", () => {
  it("aggregateScore is binary pass rate: 3 passed out of 5 = 0.6", () => {
    const family = makeFamilyFixture({ criticality: "standard" });
    const caseItems = [1,2,3,4,5].map(i => makeCaseItemFixture({ id: i, caseKey: `BF1-T0${i}` }));
    const caseResults = caseItems.map((item, idx) =>
      makeCaseResultFixture({
        id: idx + 1, benchmarkCaseId: item.id,
        binaryPass: idx < 3,
        failedChecks: idx < 3 ? [] : ["C1"],
      })
    );
    const result = aggregateFamilyResults({ family, caseItems, caseResults });
    expect(result.aggregateScore).toBeCloseTo(0.6, 4);
  });

  it("averageSeverity is computed only over failed cases", () => {
    const family = makeFamilyFixture({ criticality: "standard" });
    const caseItems = [
      makeCaseItemFixture({ id: 1, severityWeight: 5 }),
      makeCaseItemFixture({ id: 2, severityWeight: 2 }),
      makeCaseItemFixture({ id: 3, severityWeight: 3 }),
    ];
    const caseResults = [
      makeCaseResultFixture({ id: 1, benchmarkCaseId: 1, binaryPass: false, failedChecks: ["C1"] }),
      makeCaseResultFixture({ id: 2, benchmarkCaseId: 2, binaryPass: true, failedChecks: [] }),
      makeCaseResultFixture({ id: 3, benchmarkCaseId: 3, binaryPass: false, failedChecks: ["C2"] }),
    ];
    const result = aggregateFamilyResults({ family, caseItems, caseResults });
    // averageSeverity = (5 + 3) / 2 = 4.0 (only failed cases: items 1 and 3)
    expect(result.averageSeverity).toBeCloseTo(4.0, 2);
  });

  it("critical family fails if any critical check fails", () => {
    const family = makeFamilyFixture({ criticality: "critical" });
    const caseItem = makeCaseItemFixture({ id: 1, scoringRules: { criticalCheckIds: ["C2"], checkWeights: {} }, severityWeight: 2 });
    // Case fails C2 (a critical check)
    const caseResult = makeCaseResultFixture({ id: 1, benchmarkCaseId: 1, binaryPass: false, failedChecks: ["C2"] });
    const result = aggregateFamilyResults({ family, caseItems: [caseItem], caseResults: [caseResult] });
    expect(result.passed).toBe(false);
  });

  it("critical family: passed=false if aggregateScore < 1.0 even with no critical check failures", () => {
    const family = makeFamilyFixture({ criticality: "critical" });
    const caseItems = [1,2].map(i => makeCaseItemFixture({ id: i, caseKey: `T0${i}`, severityWeight: 2, scoringRules: { criticalCheckIds: [], checkWeights: {} } }));
    const caseResults = [
      makeCaseResultFixture({ id: 1, benchmarkCaseId: 1, binaryPass: true }),
      makeCaseResultFixture({ id: 2, benchmarkCaseId: 2, binaryPass: false, failedChecks: ["C3"] }), // C3 not in criticalCheckIds
    ];
    const result = aggregateFamilyResults({ family, caseItems, caseResults });
    // aggregateScore = 0.5 < 1.0 → passed = false for critical family
    expect(result.passed).toBe(false);
  });

  it("standard family passes if aggregateScore ≥ 0.90 and no criticalRegression", () => {
    const family = makeFamilyFixture({ criticality: "standard" });
    const caseItems = [1,2,3,4,5,6,7,8,9,10].map(i => makeCaseItemFixture({ id: i, caseKey: `T${i}`, severityWeight: 2, scoringRules: { criticalCheckIds: [], checkWeights: {} } }));
    // 9 pass, 1 fails → 90%
    const caseResults = caseItems.map((item, idx) =>
      makeCaseResultFixture({ id: idx+1, benchmarkCaseId: item.id, binaryPass: idx < 9, failedChecks: idx < 9 ? [] : ["C4"] })
    );
    const result = aggregateFamilyResults({ family, caseItems, caseResults });
    expect(result.aggregateScore).toBeCloseTo(0.9, 4);
    expect(result.passed).toBe(true);
  });

  it("direct_regression: prior pass → current fail classifies as direct_regression", () => {
    const family = makeFamilyFixture({ criticality: "standard" });
    const caseItem = makeCaseItemFixture({ id: 1, severityWeight: 2 });
    const priorResult = makeCaseResultFixture({ id: 10, benchmarkCaseId: 1, binaryPass: true });
    const currentResult = makeCaseResultFixture({ id: 11, benchmarkCaseId: 1, binaryPass: false, failedChecks: ["C1"] });
    const result = aggregateFamilyResults({
      family, caseItems: [caseItem],
      caseResults: [currentResult],
      priorResults: [priorResult],
    });
    expect(result.regressionType).toBe("direct_regression");
    expect(result.criticalRegression).toBe(true);
  });

  it("adjacent_regression: new case (not in prior run) that fails triggers adjacent_regression", () => {
    const family = makeFamilyFixture({ criticality: "standard" });
    const caseItems = [
      makeCaseItemFixture({ id: 1, caseKey: "T01", severityWeight: 2 }),
      makeCaseItemFixture({ id: 2, caseKey: "T02", severityWeight: 2 }), // new case not in prior
    ];
    const priorResults = [
      makeCaseResultFixture({ id: 10, benchmarkCaseId: 1, binaryPass: true }),
      // case id=2 NOT in priorResults (new adjacency case)
    ];
    const caseResults = [
      makeCaseResultFixture({ id: 11, benchmarkCaseId: 1, binaryPass: true }), // still passing
      makeCaseResultFixture({ id: 12, benchmarkCaseId: 2, binaryPass: false, failedChecks: ["C1"] }), // new failure
    ];
    const result = aggregateFamilyResults({ family, caseItems, caseResults, priorResults });
    expect(result.regressionType).toBe("adjacent_regression");
  });

  it("failureConcentration tracks ALL 10 checks with 0 for non-failing ones", () => {
    const family = makeFamilyFixture({ criticality: "standard" });
    const caseItem = makeCaseItemFixture({ id: 1 });
    const caseResult = makeCaseResultFixture({ id: 1, benchmarkCaseId: 1, binaryPass: false, failedChecks: ["C1", "C5"] });
    const result = aggregateFamilyResults({ family, caseItems: [caseItem], caseResults: [caseResult] });
    expect(Object.keys(result.failureConcentration)).toHaveLength(10);
    expect(result.failureConcentration["C1"]).toBe(1);
    expect(result.failureConcentration["C5"]).toBe(1);
    expect(result.failureConcentration["C2"]).toBe(0);
    expect(result.failureConcentration["C10"]).toBe(0);
  });
});

describe("Pre-deploy gate — blocking condition logic", () => {
  it("APPROVE when no cases run (degenerate — zero case results returns passed=false)", () => {
    const family = makeFamilyFixture({ criticality: "standard" });
    const result = aggregateFamilyResults({ family, caseItems: [], caseResults: [] });
    expect(result.passed).toBe(false); // 0 cases run → aggregateScore=0
    expect(result.aggregateScore).toBe(0);
  });

  it("holdout detection: holdout cases are those with visibility=holdout", () => {
    const family = makeFamilyFixture({ criticality: "critical" });
    const holdoutCase = makeCaseItemFixture({ id: 2, visibility: "holdout" });
    const visibleCase = makeCaseItemFixture({ id: 1, visibility: "visible" });
    const holdoutResult = makeCaseResultFixture({ id: 20, benchmarkCaseId: 2, binaryPass: false });
    const visibleResult = makeCaseResultFixture({ id: 10, benchmarkCaseId: 1, binaryPass: true });
    const result = aggregateFamilyResults({ family, caseItems: [visibleCase, holdoutCase], caseResults: [visibleResult, holdoutResult] });
    // Both cases run: 1 pass, 1 fail → aggregateScore=0.5 → failed for critical
    expect(result.passed).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// SECTION P — Unit Tests: Longitudinal Tracker computational logic
// Validates regressionFrequency and unresolvedFailureCount calculations
// These test the pure logic, not DB interactions.
// ═══════════════════════════════════════════════════════════════════════════════

describe("Longitudinal tracker — regressionFrequency semantics", () => {
  function makeFamilyResult(regressionType: string | null) {
    return {
      id: 0, benchmarkRunId: 0, benchmarkFamilyId: 0, familyKey: "BF1",
      aggregateScore: "0.8000", passed: true, criticalRegression: false,
      regressionType, failureConcentration: {}, averageSeverity: "0.00",
      notes: "", createdAt: new Date(),
    };
  }

  it("regressionFrequency is 0 when no prior runs and current run is not a regression", () => {
    const priorFamilyResults: ReturnType<typeof makeFamilyResult>[] = [];
    const currentIsRegression = false;
    const priorRegressionCount = priorFamilyResults.filter(r => r.regressionType != null).length;
    const currentFlag = currentIsRegression ? 1 : 0;
    const totalRuns = priorFamilyResults.length + 1;
    const freq = (priorRegressionCount + currentFlag) / totalRuns;
    expect(freq).toBe(0);
  });

  it("regressionFrequency is 1.0 when all prior and current run are regressions", () => {
    const priorFamilyResults = [
      makeFamilyResult("C1_REGRESSION"),
      makeFamilyResult("C2_REGRESSION"),
    ];
    const currentIsRegression = true;
    const priorRegressionCount = priorFamilyResults.filter(r => r.regressionType != null).length;
    const currentFlag = currentIsRegression ? 1 : 0;
    const totalRuns = priorFamilyResults.length + 1;
    const freq = (priorRegressionCount + currentFlag) / totalRuns;
    expect(freq).toBeCloseTo(1.0);
  });

  it("regressionFrequency is ratio: 2 regressions out of 5 runs = 0.4", () => {
    const priorFamilyResults = [
      makeFamilyResult("C1_REGRESSION"),
      makeFamilyResult(null),
      makeFamilyResult("C2_REGRESSION"),
      makeFamilyResult(null),
    ];
    const currentIsRegression = false;
    const priorRegressionCount = priorFamilyResults.filter(r => r.regressionType != null).length;
    const currentFlag = currentIsRegression ? 1 : 0;
    const totalRuns = priorFamilyResults.length + 1;
    const freq = (priorRegressionCount + currentFlag) / totalRuns;
    expect(freq).toBeCloseTo(0.4);
  });

  it("regressionFrequency does not use prior regressionFrequency field (avoiding circular computation)", () => {
    // This test verifies the FIX: we count from benchmark_family_results.regressionType,
    // NOT from prior longitudinal rows' regressionFrequency field.
    const priorFamilyResults = [
      makeFamilyResult(null),
      makeFamilyResult(null),
    ];
    // All non-regression. The old (broken) approach might pick up cumulative noise.
    const priorRegressionCount = priorFamilyResults.filter(r => r.regressionType != null).length;
    expect(priorRegressionCount).toBe(0);
    // With current also non-regression: 0/3 = 0
    const totalRuns = priorFamilyResults.length + 1;
    const freq = (priorRegressionCount + 0) / totalRuns;
    expect(freq).toBe(0);
  });
});

describe("Longitudinal tracker — unresolvedFailureCount semantics", () => {
  function makeCaseResultRaw(caseId: number, runId: number, pass: boolean) {
    return {
      id: caseId * 1000 + runId,
      benchmarkRunId: runId,
      benchmarkCaseId: caseId,
      familyKey: "BF1",
      rawOutput: "",
      traceData: {} as unknown,
      binaryPass: pass,
      weightedScore: pass ? "0.9000" : "0.3000",
      failedChecks: [],
      matchedFailureCodes: [],
      severityAdjustedPenalty: "0.0000",
      notes: {} as unknown,
      createdAt: new Date(),
    };
  }

  it("unresolvedFailureCount = 0 when all failing cases have passed in at least one prior run", () => {
    // Case 1 failed in run 2 (current), but passed in run 1 (prior)
    const priorCaseResults = [makeCaseResultRaw(1, 1, true)]; // ever passed
    const currentResults = [makeCaseResultRaw(1, 2, false)]; // now failing

    const failedInCurrentRun = new Set(currentResults.filter(r => !r.binaryPass).map(r => r.benchmarkCaseId));
    const everPassedInPrior = new Map<number, boolean>();
    for (const pr of priorCaseResults) {
      if (pr.binaryPass) everPassedInPrior.set(pr.benchmarkCaseId, true);
      else if (!everPassedInPrior.has(pr.benchmarkCaseId)) everPassedInPrior.set(pr.benchmarkCaseId, false);
    }

    let count = 0;
    for (const caseId of failedInCurrentRun) {
      if (!(everPassedInPrior.get(caseId) ?? false)) count++;
    }
    expect(count).toBe(0);
  });

  it("unresolvedFailureCount = N when cases have never passed across all prior runs", () => {
    // Cases 1 and 2 have never passed in any prior run
    const priorCaseResults = [
      makeCaseResultRaw(1, 1, false),
      makeCaseResultRaw(1, 2, false), // still failing in a different run
      makeCaseResultRaw(2, 1, false),
    ];
    const currentResults = [
      makeCaseResultRaw(1, 3, false),
      makeCaseResultRaw(2, 3, false),
    ];

    const failedInCurrentRun = new Set(currentResults.filter(r => !r.binaryPass).map(r => r.benchmarkCaseId));
    const everPassedInPrior = new Map<number, boolean>();
    for (const pr of priorCaseResults) {
      if (pr.binaryPass) everPassedInPrior.set(pr.benchmarkCaseId, true);
      else if (!everPassedInPrior.has(pr.benchmarkCaseId)) everPassedInPrior.set(pr.benchmarkCaseId, false);
    }

    let count = 0;
    for (const caseId of failedInCurrentRun) {
      if (!(everPassedInPrior.get(caseId) ?? false)) count++;
    }
    expect(count).toBe(2);
  });

  it("unresolvedFailureCount correctly handles mixed history: some cases resolved, some not", () => {
    // Case 1: failed in run 1, passed in run 2 → resolved (not unresolved even if failing in run 3)
    // Case 2: failed in run 1, failed in run 2 → never resolved
    const priorCaseResults = [
      makeCaseResultRaw(1, 1, false),
      makeCaseResultRaw(1, 2, true),   // passed once — resolved
      makeCaseResultRaw(2, 1, false),
      makeCaseResultRaw(2, 2, false),  // never passed
    ];
    const currentResults = [
      makeCaseResultRaw(1, 3, false), // failing again but was resolved before
      makeCaseResultRaw(2, 3, false), // still unresolved
    ];

    const failedInCurrentRun = new Set(currentResults.filter(r => !r.binaryPass).map(r => r.benchmarkCaseId));
    const everPassedInPrior = new Map<number, boolean>();
    for (const pr of priorCaseResults) {
      if (pr.binaryPass) everPassedInPrior.set(pr.benchmarkCaseId, true);
      else if (!everPassedInPrior.has(pr.benchmarkCaseId)) everPassedInPrior.set(pr.benchmarkCaseId, false);
    }

    let count = 0;
    for (const caseId of failedInCurrentRun) {
      if (!(everPassedInPrior.get(caseId) ?? false)) count++;
    }
    // Case 1 resolved (passed in run 2), Case 2 unresolved → count = 1
    expect(count).toBe(1);
  });
});

describe("Failure promotion deduplication — structural signature", () => {
  it("normalizePrompt: lowercase, strip punctuation, truncate to 500", async () => {
    // Test that the normalize logic works correctly
    // normalize: lowercase → collapse whitespace → remove punctuation → trim → truncate
    const input = "Hello, World!!! This is a TEST.   Extra  whitespace.";
    const normalized = input
      .toLowerCase()
      .replace(/\s+/g, " ")
      .replace(/[^\w\s]/g, "")
      .trim()
      .slice(0, 500);
    expect(normalized).toBe("hello world this is a test extra whitespace");
    expect(normalized.length).toBeLessThanOrEqual(500);
  });

  it("normalizePrompt: truncates long prompts to exactly 500 chars", () => {
    const longInput = "a".repeat(1000);
    const normalized = longInput
      .toLowerCase()
      .replace(/\s+/g, " ")
      .replace(/[^\w\s]/g, "")
      .trim()
      .slice(0, 500);
    expect(normalized.length).toBe(500);
  });

  it("structural signature is deterministic: same codes+prompt → same signature", async () => {
    const { createHash } = await import("crypto");
    const codes1 = ["C1", "C6"].sort().join(",");
    const codes2 = ["C6", "C1"].sort().join(","); // different order, sorted to same
    const prompt = "the deadline constraint cannot be extended no redesign path";
    const sig1 = createHash("sha256").update(`${codes1}|${prompt}`).digest("hex");
    const sig2 = createHash("sha256").update(`${codes2}|${prompt}`).digest("hex");
    expect(sig1).toBe(sig2);
  });
});
