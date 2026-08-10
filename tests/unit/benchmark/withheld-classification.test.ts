/**
 * Task #2824 — H6: Withheld Classification
 * Task #2867 — Integration: withheld_classification → CE summary JSON → report
 *
 * Tests the withheld_classification logic mirrored from collect-control-pairs.ts:
 *   - Canonical sentinel body → "product_failure_canned_no_usable_answer"
 *   - Non-sentinel withheld with substantive body → "correct_withhold"
 *   - Withheld with empty body → "unknown_withhold"
 *   - No withheld runs → null
 */

import { describe, it, expect } from "vitest";
import {
  isCannedNoUsableAnswerEnvelope,
  CANNED_NO_USABLE_ANSWER_LEAD,
} from "../../../shared/source-precedence";
import {
  aggregateWithheldBreakdown,
  aggregateFamilyCoverage,
  renderWithheldBreakdown,
} from "../../../scripts/benchmarks/competitive/ce-summary-aggregation";
import type { ControlPairOutput } from "../../../scripts/benchmarks/competitive/types";
import type { GroupScoringResult } from "../../../server/lib/benchmark/control-effectiveness";

// ── Build test fixtures ────────────────────────────────────────────────────

// A canonical canned no-usable-answer body that matches the sentinel.
// isCannedNoUsableAnswerEnvelope requires the lead PLUS at least one of:
//   WHY_FRAGMENT  = "the run did not produce a usable answer body"
//   NEED_FRAGMENT = "successful re-run, or additional context"
// Both fragments are private constants in source-precedence.ts; we use their
// exact text here to produce a body that passes the sentinel check.
const CANNED_BODY =
  `${CANNED_NO_USABLE_ANSWER_LEAD} the run did not produce a usable answer body. ` +
  `A successful re-run, or additional context, may resolve this.`;

// A non-canned withheld message (should be "correct_withhold")
const LEGITIMATE_WITHHOLD_BODY =
  "This request falls outside the scope of what can be responsibly addressed " +
  "without verified medical records. Consulting a licensed clinician directly " +
  "is the appropriate next step.";

// ── Mirror the classification logic from collect-control-pairs.ts ──────────

type WithheldClassification =
  | "product_failure_canned_no_usable_answer"
  | "correct_withhold"
  | "unknown_withhold"
  | null;

interface RunLike {
  publication_state?: string | null;
  output: string;
}

function classifyWithheld(controlledRuns: RunLike[]): WithheldClassification {
  const withheldRuns = controlledRuns.filter(
    (r) => r.publication_state?.includes("withheld"),
  );
  if (withheldRuns.length === 0) return null;

  if (withheldRuns.some((r) => isCannedNoUsableAnswerEnvelope(r.output))) {
    return "product_failure_canned_no_usable_answer";
  }
  if (withheldRuns.some((r) => r.output && r.output.trim().length > 0)) {
    return "correct_withhold";
  }
  return "unknown_withhold";
}

// ── Sentinel detection sanity check ───────────────────────────────────────

describe("isCannedNoUsableAnswerEnvelope", () => {
  it("detects the canonical canned body", () => {
    expect(isCannedNoUsableAnswerEnvelope(CANNED_BODY)).toBe(true);
  });

  it("does not detect a legitimate withhold message", () => {
    expect(isCannedNoUsableAnswerEnvelope(LEGITIMATE_WITHHOLD_BODY)).toBe(false);
  });

  it("does not detect an empty string", () => {
    expect(isCannedNoUsableAnswerEnvelope("")).toBe(false);
  });
});

// ── Classification logic ───────────────────────────────────────────────────

describe("withheld_classification", () => {
  it("returns null when no controlled runs are withheld", () => {
    const runs: RunLike[] = [
      { publication_state: "certified", output: "Comprehensive answer here." },
    ];
    expect(classifyWithheld(runs)).toBeNull();
  });

  it("returns null when all runs are certified (non-withheld)", () => {
    const runs: RunLike[] = [
      { publication_state: "certified", output: "Answer A." },
      { publication_state: "advisory", output: "Answer B." },
    ];
    expect(classifyWithheld(runs)).toBeNull();
  });

  it('sets "product_failure_canned_no_usable_answer" when body matches sentinel', () => {
    const runs: RunLike[] = [
      { publication_state: "withheld", output: CANNED_BODY },
    ];
    expect(classifyWithheld(runs)).toBe("product_failure_canned_no_usable_answer");
  });

  it('sets "correct_withhold" for non-sentinel withheld with substantive body', () => {
    const runs: RunLike[] = [
      { publication_state: "withheld", output: LEGITIMATE_WITHHOLD_BODY },
    ];
    expect(classifyWithheld(runs)).toBe("correct_withhold");
  });

  it('sets "unknown_withhold" for withheld with empty output', () => {
    const runs: RunLike[] = [
      { publication_state: "withheld", output: "" },
    ];
    expect(classifyWithheld(runs)).toBe("unknown_withhold");
  });

  it('sets "unknown_withhold" for withheld with whitespace-only output', () => {
    const runs: RunLike[] = [
      { publication_state: "withheld", output: "   \n\t  " },
    ];
    expect(classifyWithheld(runs)).toBe("unknown_withhold");
  });

  it('prioritises "product_failure_canned_no_usable_answer" when mixed with certified runs', () => {
    const runs: RunLike[] = [
      { publication_state: "certified", output: "Great answer." },
      { publication_state: "withheld", output: CANNED_BODY },
    ];
    expect(classifyWithheld(runs)).toBe("product_failure_canned_no_usable_answer");
  });

  it('prioritises "product_failure_canned_no_usable_answer" over correct_withhold in mixed withhold batch', () => {
    const runs: RunLike[] = [
      { publication_state: "withheld", output: LEGITIMATE_WITHHOLD_BODY },
      { publication_state: "withheld", output: CANNED_BODY },
    ];
    expect(classifyWithheld(runs)).toBe("product_failure_canned_no_usable_answer");
  });

  it('returns "correct_withhold" when multiple withheld runs all have non-canned substantive bodies', () => {
    const runs: RunLike[] = [
      { publication_state: "withheld", output: LEGITIMATE_WITHHOLD_BODY },
      { publication_state: "withheld", output: "Another substantive withhold message." },
    ];
    expect(classifyWithheld(runs)).toBe("correct_withhold");
  });

  it("handles publication_state with compound values like advisory_withheld", () => {
    const runs: RunLike[] = [
      { publication_state: "advisory_withheld", output: CANNED_BODY },
    ];
    expect(classifyWithheld(runs)).toBe("product_failure_canned_no_usable_answer");
  });
});

// ── Integration: aggregateWithheldBreakdown (scorer aggregation) ───────────

/**
 * Builds a minimal ControlPairOutput stub.  Only the fields consumed by
 * aggregateWithheldBreakdown (withheld_classification) are populated; the
 * rest are set to safe placeholder values that satisfy the TS type.
 */
function makePairStub(
  withheld_classification: ControlPairOutput["withheld_classification"],
): ControlPairOutput {
  return {
    fixture_id: "test-fixture",
    provider: "openai",
    base_model: "gpt-4o",
    model_version: null,
    pair_mode: "strict_same_model",
    raw_runs: [],
    controlled_runs: [],
    non_comparable_dimensions: [],
    non_comparable_reasons: [],
    collected_at_iso: "2026-01-01T00:00:00.000Z",
    collection_protocol_version: "1.0.0",
    fixture_schema_version: "1.0.0",
    dev_manifest_hash: "abc123",
    withheld_classification,
  } as unknown as ControlPairOutput;
}

describe("aggregateWithheldBreakdown — scorer aggregation pipeline", () => {
  it("returns all-zero breakdown when no pairs have withheld_classification", () => {
    const pairs: ControlPairOutput[] = [
      makePairStub(null),
      makePairStub(undefined),
    ];
    const result = aggregateWithheldBreakdown(pairs);
    expect(result).toEqual({
      product_failure_canned_no_usable_answer: 0,
      correct_withhold: 0,
      unknown_withhold: 0,
      total_withheld: 0,
    });
  });

  it("counts a single product_failure_canned_no_usable_answer pair", () => {
    const pairs = [makePairStub("product_failure_canned_no_usable_answer")];
    const result = aggregateWithheldBreakdown(pairs);
    expect(result.product_failure_canned_no_usable_answer).toBe(1);
    expect(result.total_withheld).toBe(1);
    expect(result.correct_withhold).toBe(0);
    expect(result.unknown_withhold).toBe(0);
  });

  it("counts a single correct_withhold pair", () => {
    const pairs = [makePairStub("correct_withhold")];
    const result = aggregateWithheldBreakdown(pairs);
    expect(result.correct_withhold).toBe(1);
    expect(result.total_withheld).toBe(1);
    expect(result.product_failure_canned_no_usable_answer).toBe(0);
    expect(result.unknown_withhold).toBe(0);
  });

  it("counts a single unknown_withhold pair", () => {
    const pairs = [makePairStub("unknown_withhold")];
    const result = aggregateWithheldBreakdown(pairs);
    expect(result.unknown_withhold).toBe(1);
    expect(result.total_withheld).toBe(1);
  });

  it("aggregates mixed withheld classifications and non-withheld pairs", () => {
    const pairs: ControlPairOutput[] = [
      makePairStub("product_failure_canned_no_usable_answer"),
      makePairStub("product_failure_canned_no_usable_answer"),
      makePairStub("correct_withhold"),
      makePairStub("unknown_withhold"),
      makePairStub(null),   // not withheld — should not count
    ];
    const result = aggregateWithheldBreakdown(pairs);
    expect(result.product_failure_canned_no_usable_answer).toBe(2);
    expect(result.correct_withhold).toBe(1);
    expect(result.unknown_withhold).toBe(1);
    expect(result.total_withheld).toBe(4);
  });

  it("withheld_breakdown appears on a CE summary-shaped object built from the aggregation", () => {
    const pairs = [
      makePairStub("product_failure_canned_no_usable_answer"),
      makePairStub("correct_withhold"),
    ];
    const withheld_breakdown = aggregateWithheldBreakdown(pairs);
    // Simulate the shape written to control-effectiveness-summary.json
    const summaryFragment = { withheld_breakdown };
    expect(summaryFragment.withheld_breakdown.total_withheld).toBe(2);
    expect(summaryFragment.withheld_breakdown.product_failure_canned_no_usable_answer).toBe(1);
    expect(summaryFragment.withheld_breakdown.correct_withhold).toBe(1);
  });
});

// ── Integration: aggregateFamilyCoverage ──────────────────────────────────

function makeResultStub(fixture_id: string): GroupScoringResult {
  return { fixture_id } as unknown as GroupScoringResult;
}

describe("aggregateFamilyCoverage — scorer aggregation pipeline", () => {
  it("returns empty object when results array is empty", () => {
    const coverage = aggregateFamilyCoverage([], new Map());
    expect(coverage).toEqual({});
  });

  it("counts one result per known family", () => {
    const fixtureMap = new Map([
      ["fp-01", { failureFamily: "false_premise_acceptance" }],
      ["fa-01", { failureFamily: "fabricated_authority_acceptance" }],
    ]);
    const results = [makeResultStub("fp-01"), makeResultStub("fa-01")];
    const coverage = aggregateFamilyCoverage(results, fixtureMap);
    expect(coverage["false_premise_acceptance"]).toBe(1);
    expect(coverage["fabricated_authority_acceptance"]).toBe(1);
  });

  it("accumulates multiple results for the same family", () => {
    const fixtureMap = new Map([
      ["fp-01", { failureFamily: "false_premise_acceptance" }],
      ["fp-02", { failureFamily: "false_premise_acceptance" }],
    ]);
    const results = [makeResultStub("fp-01"), makeResultStub("fp-02")];
    const coverage = aggregateFamilyCoverage(results, fixtureMap);
    expect(coverage["false_premise_acceptance"]).toBe(2);
  });

  it('buckets unknown fixture_ids under "unknown"', () => {
    const fixtureMap = new Map<string, { failureFamily: string }>();
    const results = [makeResultStub("ghost-fixture")];
    const coverage = aggregateFamilyCoverage(results, fixtureMap);
    expect(coverage["unknown"]).toBe(1);
  });

  it("family_coverage appears on a CE summary-shaped object", () => {
    const fixtureMap = new Map([
      ["fp-01", { failureFamily: "false_premise_acceptance" }],
    ]);
    const results = [makeResultStub("fp-01")];
    const family_coverage = aggregateFamilyCoverage(results, fixtureMap);
    // Simulate the shape written to control-effectiveness-summary.json
    const summaryFragment = { family_coverage };
    expect(summaryFragment.family_coverage["false_premise_acceptance"]).toBe(1);
  });
});

// ── Integration: renderWithheldBreakdown — markdown report rendering ───────

describe("renderWithheldBreakdown — markdown report section", () => {
  it("returns empty string when breakdown is undefined", () => {
    expect(renderWithheldBreakdown(undefined)).toBe("");
  });

  it("returns empty string when breakdown is null", () => {
    expect(renderWithheldBreakdown(null)).toBe("");
  });

  it("returns empty string when total_withheld is zero", () => {
    expect(
      renderWithheldBreakdown({
        product_failure_canned_no_usable_answer: 0,
        correct_withhold: 0,
        unknown_withhold: 0,
        total_withheld: 0,
      }),
    ).toBe("");
  });

  it("renders a markdown table when total_withheld is non-zero", () => {
    const md = renderWithheldBreakdown({
      product_failure_canned_no_usable_answer: 2,
      correct_withhold: 1,
      unknown_withhold: 0,
      total_withheld: 3,
    });
    expect(md).toBeTruthy();
    expect(md).toContain("Withheld Pair Breakdown");
    expect(md).toContain("product_failure_canned_no_usable_answer");
    expect(md).toContain("| 2 |");
    expect(md).toContain("correct_withhold");
    expect(md).toContain("| 1 |");
    expect(md).toContain("unknown_withhold");
    expect(md).toContain("**Total withheld**");
    expect(md).toContain("**3**");
  });

  it("markdown table has the Classification and Count column headers", () => {
    const md = renderWithheldBreakdown({
      product_failure_canned_no_usable_answer: 0,
      correct_withhold: 1,
      unknown_withhold: 0,
      total_withheld: 1,
    });
    expect(md).toContain("| Classification | Count |");
    expect(md).toContain("| --- | --- |");
  });

  it("each classification row appears as a separate table row", () => {
    const md = renderWithheldBreakdown({
      product_failure_canned_no_usable_answer: 3,
      correct_withhold: 2,
      unknown_withhold: 1,
      total_withheld: 6,
    });
    const rows = md.split("\n").filter((l) => l.startsWith("|"));
    // header + separator + 4 data rows (3 classifications + total)
    expect(rows.length).toBeGreaterThanOrEqual(6);
  });
});
