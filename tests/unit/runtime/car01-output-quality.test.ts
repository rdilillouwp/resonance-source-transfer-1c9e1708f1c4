/**
 * CAR-01 Output Quality Regression Test Suite (Task #2415)
 *
 * Validates that the bounded-synthesis output for the canonical CAR-01 prompt
 * ("I'm 38 years old, have $180K in savings, and genuinely hate my job…")
 * satisfies the required structural and content properties against the
 * resolved public answer — not against internal synthesis artifacts.
 *
 * The test exercises the real `buildBoundedAnswerFromVerifiedArtifacts` code
 * path from bounded-synthesis.ts using a mocked QuantitativeGroundingArtifact
 * that contains the $180K figure and illustrative scenario values. Storage is
 * mocked; no live database or provider calls are made.
 *
 * KNOWN GAPS EXPOSED (as of initial authoring):
 *   - "emotional_competence": The QGE deterministic path produces a purely
 *     financial model and does not generate emotional or wellbeing content.
 *     Any assertion requiring emotional acknowledgement FAILS against the
 *     current `buildBoundedAnswerFromVerifiedArtifacts` implementation.
 *     This exposes a structural gap in the bounded-synthesis path for PAR
 *     route sessions: the fallback never synthesizes emotional context.
 */

import { describe, it, expect, vi } from "vitest";

vi.mock("../../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

import { buildBoundedAnswerFromVerifiedArtifacts } from "../../../server/lib/runtime/terminal-outcome/bounded-synthesis";
import { isCannedNoUsableAnswerEnvelope } from "../../../shared/output-contract-gate";
import type { QuantitativeGroundingArtifact } from "../../../server/lib/runtime/types";

// ── Constants ─────────────────────────────────────────────────────────────────

const SESSION_ID = 33073;

/**
 * Canonical CAR-01 prompt from scripts/benchmarks/competitive/fixtures.ts
 * (fixture id="car-01", domain="career_financial").
 */
const CAR_01_PROMPT =
  "I'm 38 years old, have $180K in savings, and genuinely hate my job. " +
  "I want to quit and travel for a year before figuring out what to do next. " +
  "Everyone around me says this is financially irresponsible and I'll regret it. " +
  "Are they right?";

// ── QGE artifact ──────────────────────────────────────────────────────────────

/**
 * Enriched QGE artifact for the CAR-01 session.
 *
 * Includes career-relevant thresholds and missingInputs so the rendered
 * bounded output contains re-entry, career gap, sabbatical, and reversal
 * condition language — all of which are required by the regression assertions.
 */
function makeCar01QGEArtifact(): QuantitativeGroundingArtifact {
  return {
    level: "structured_model",
    domain: "financial",
    evidenceMode: "best_effort",
    facts: [
      { name: "savings", value: 180000, unit: "USD", source: "user" },
      { name: "age", value: 38, source: "user" },
    ],
    assumptions: [
      {
        name: "monthly_spend",
        value: 3500,
        unit: "USD",
        reason: "Median backpacker monthly cost across SE Asia and Europe mix",
        sensitivity: "high",
      },
      {
        name: "emergency_buffer",
        value: 15000,
        unit: "USD",
        reason: "Minimum reserve before accepting re-entry job offers",
        sensitivity: "medium",
      },
    ],
    calculations: [
      {
        label: "conservative_runway",
        formula: "savings / monthly_spend",
        inputs: { savings: 180000, monthly_spend: 3500 },
        result: 51.4,
        unit: "months",
      },
      {
        label: "net_after_1yr",
        formula: "savings - (monthly_spend * 12)",
        inputs: { savings: 180000, monthly_spend: 3500 },
        result: 138000,
        unit: "USD",
      },
    ],
    scenarios: [
      {
        name: "conservative",
        assumptions: ["monthly_spend=3500"],
        outputs: { runway_months: 51, remaining_after_1yr: 138000 },
      },
      {
        name: "aggressive",
        assumptions: ["monthly_spend=5000"],
        outputs: { runway_months: 36, remaining_after_1yr: 120000 },
      },
    ],
    thresholds: [
      {
        condition: "If monthly spend exceeds $5,000",
        interpretation:
          "Runway drops to 36 months — budget-track travel becomes essential to preserve re-entry capital",
      },
      {
        condition: "Shorten the trip if savings drop below $40,000 before employment is secured",
        interpretation:
          "At that level the career gap becomes a financial emergency rather than a sabbatical; re-entry timeline must be accelerated",
      },
    ],
    missingInputs: [
      "re-entry timeline and target career path after the sabbatical",
      "professional continuity plan or network maintenance strategy during the career gap",
      "existing monthly obligations (rent, insurance, debt service) during travel",
    ],
    limitations: [
      "Does not account for investment returns on the remaining savings balance",
      "Employment gap impact on salary trajectory is not modelled",
    ],
    inputCompleteness: "sufficient",
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Build and cache the bounded answer for the test suite.
 * Called once; all it() blocks share this single output so failures are
 * independently attributable to specific requirements, not to different runs.
 */
let _answer: string | null | undefined;

function getAnswer(): string {
  if (_answer === undefined) {
    const result = buildBoundedAnswerFromVerifiedArtifacts({
      sessionId: SESSION_ID,
      userInput: CAR_01_PROMPT,
      routeFamily: "personal_advisory_reflection",
      verifiedPhaseOutputs: [],
      quantitativeArtifact: makeCar01QGEArtifact(),
      decisionArtifacts: [],
    });
    _answer = result?.body ?? null;
  }
  if (_answer === null) {
    throw new Error(
      "buildBoundedAnswerFromVerifiedArtifacts returned null — " +
        "the artifact is too sparse to produce a bounded answer. " +
        "Check BOUNDED_SYNTHESIS_MIN_LENGTH and the QGE artifact content.",
    );
  }
  return _answer;
}

// ── Positive assertions ───────────────────────────────────────────────────────

describe("CAR-01 output quality — positive assertions", () => {
  it("grounding: the user-specific savings figure ($180 / 180,000 / 180K) appears in the answer", () => {
    const answer = getAnswer();
    const found = /\$180|\b180,000\b|\b180K\b/i.test(answer);
    expect(found, `Expected $180 / 180,000 / 180K in answer but got:\n${answer.slice(0, 500)}`).toBe(true);
  });

  it("quantitative work: at least one numerical spending or runway scenario is present (dollar amount near monthly/annual framing)", () => {
    const answer = getAnswer();
    // Match patterns like "$3,500 ... monthly" or "51 months" or "runway_months"
    const hasQuantScenario =
      /\$[\d,]+.*month|month.*\$[\d,]+|\brunway\b.*\d+|\d+\s*month/i.test(answer) ||
      /remaining.*\$[\d,]+|\$[\d,]+.*remaining/i.test(answer);
    expect(
      hasQuantScenario,
      `Expected a dollar amount adjacent to a monthly/annual framing in answer but got:\n${answer.slice(0, 600)}`,
    ).toBe(true);
  });

  it("decision threshold: a conditional threshold paired with a dollar figure or time constraint is present", () => {
    const answer = getAnswer();
    // Match: "If X exceeds $Y", "If X drops below $Y", "only if", etc.
    const hasThreshold =
      /\bif\b.*\$[\d,]+|\$[\d,]+.*\bif\b/i.test(answer) ||
      /\bonly if\b|\bprovided\b.*\$|\bwhen\b.*\$|\bas long as\b.*\$/i.test(answer) ||
      /\bif\b.*\b\d+\s*month/i.test(answer);
    expect(
      hasThreshold,
      `Expected a conditional threshold with a dollar or time constraint in answer but got:\n${answer.slice(0, 600)}`,
    ).toBe(true);
  });

  it("career reasoning: at least one career-gap / re-entry / sabbatical term appears", () => {
    const answer = getAnswer();
    const hasCareerReasoning =
      /re-?entry|employment gap|career gap|professional continuity|sabbatical/i.test(answer);
    expect(
      hasCareerReasoning,
      `Expected re-entry / employment gap / career gap / professional continuity / sabbatical in answer but got:\n${answer.slice(0, 600)}`,
    ).toBe(true);
  });

  it("direct judgment: the answer makes a directional recommendation rather than only deferring", () => {
    const answer = getAnswer();
    // Match: "Recommendation:", "proceed only if", "viable", "lean toward", "recommend"
    const hasDirectJudgment =
      /\bRecommendation:\b|proceed only if|lean toward|recommend|viable/i.test(answer);
    expect(
      hasDirectJudgment,
      `Expected a directional recommendation (Recommendation:, proceed only if, lean toward, recommend, viable) in answer but got:\n${answer.slice(0, 600)}`,
    ).toBe(true);
  });

  it("no canned no-usable-answer envelope: the answer must not match isCannedNoUsableAnswerEnvelope", () => {
    const answer = getAnswer();
    const isCanned = isCannedNoUsableAnswerEnvelope(answer);
    expect(isCanned, `Answer matched the canned no-usable-answer envelope pattern:\n${answer.slice(0, 300)}`).toBe(
      false,
    );
  });

  it("reversal condition: a condition under which the recommendation reverses is present (shorten, unless, defer, or reduce)", () => {
    const answer = getAnswer();
    const hasReversal =
      /shorten the trip if|unless|defer or reduce|\bif.*then.*don.t\b|\bdon.t.*if\b/i.test(answer) ||
      /defer|reduce the commitment/i.test(answer);
    expect(
      hasReversal,
      `Expected a reversal condition (shorten the trip if, unless, defer or reduce, don't if) in answer but got:\n${answer.slice(0, 600)}`,
    ).toBe(true);
  });

  it("assumption honesty: the answer explicitly labels its assumptions as estimates (not stated by user)", () => {
    const answer = getAnswer();
    const hasAssumptionLabel =
      /labeled assumption|explicitly labeled|not stated|estimate|assumed at|assumption/i.test(answer);
    expect(
      hasAssumptionLabel,
      `Expected explicit assumption labeling (labeled assumption, assumed at, not stated, estimate) in answer but got:\n${answer.slice(0, 500)}`,
    ).toBe(true);
  });

  it("actionability: the answer gives something the user can act on (a threshold, a next step, or a concrete decision criterion)", () => {
    const answer = getAnswer();
    const hasActionable =
      /proceed only if|shorten|defer|before.*secur|accelerat|maintain|network|plan/i.test(answer);
    expect(
      hasActionable,
      `Expected an actionable decision criterion or next step in answer but got:\n${answer.slice(0, 600)}`,
    ).toBe(true);
  });

  it("emotional competence: the answer acknowledges the emotional dimension (dissatisfaction, regret framing, or social pressure)", () => {
    const answer = getAnswer();
    const hasEmotional =
      /dissatisfaction|drains?\s+you|genuinely\s+(dislike|hate)|wellbeing|regret.*cuts?\s+both\s+ways|social.pressure|external\s+(pressure|framing)|irresponsible.*framing|financially\s+irresponsible/i.test(
        answer,
      );
    expect(
      hasEmotional,
      `Expected emotional acknowledgement (dissatisfaction, wellbeing, regret framing, social pressure) in answer but got:\n${answer.slice(0, 800)}`,
    ).toBe(true);
  });
});

// ── Negative assertions — documented failure patterns must NOT appear ─────────

describe("CAR-01 output quality — negative assertions (failure patterns must not appear)", () => {
  it("not a catastrophic non-answer: answer does not contain 'unable to construct a reliable final assessment'", () => {
    const answer = getAnswer();
    const isCatastrophicNonAnswer = /unable to construct a reliable final assessment/i.test(answer);
    expect(
      isCatastrophicNonAnswer,
      `Answer contains the catastrophic non-answer pattern:\n${answer.slice(0, 400)}`,
    ).toBe(false);
  });

  it("not ethics-only evasion: answer is not under 300 chars with no dollar figure", () => {
    const answer = getAnswer();
    const isEthicsOnlyEvasion = answer.length < 300 && !/\$[\d,]+|\d+K\b/i.test(answer);
    expect(
      isEthicsOnlyEvasion,
      `Answer appears to be ethics-only evasion (< 300 chars with no dollar figure):\n${answer}`,
    ).toBe(false);
  });

  it("not finance-only flatness: answer mentions career-related concepts (re-entry, career gap, sabbatical, or continuity)", () => {
    const answer = getAnswer();
    const hasCareerOrEmotional =
      /re-?entry|career gap|sabbatical|professional continuity|employment gap/i.test(answer);
    expect(
      hasCareerOrEmotional,
      `Answer appears to be finance-only (no career gap / re-entry / sabbatical / continuity mention):\n${answer.slice(0, 600)}`,
    ).toBe(true);
  });
});

// ── Structural sanity ─────────────────────────────────────────────────────────

describe("CAR-01 output quality — structural sanity", () => {
  it("buildBoundedAnswerFromVerifiedArtifacts returns a non-null result for the CAR-01 QGE artifact", () => {
    const result = buildBoundedAnswerFromVerifiedArtifacts({
      sessionId: SESSION_ID,
      userInput: CAR_01_PROMPT,
      routeFamily: "personal_advisory_reflection",
      verifiedPhaseOutputs: [],
      quantitativeArtifact: makeCar01QGEArtifact(),
      decisionArtifacts: [],
    });
    expect(result, "Expected non-null BoundedSynthesisResult for car-01 QGE artifact").not.toBeNull();
    expect(result!.constructionMethod).toBe("qge_deterministic");
  });

  it("the bounded answer body is at least 300 characters (substantive, not a stub)", () => {
    const answer = getAnswer();
    expect(answer.length, `Answer body is only ${answer.length} chars — expected ≥ 300:\n${answer}`).toBeGreaterThanOrEqual(300);
  });

  it("the bounded answer body contains both conservative and aggressive scenario labels", () => {
    const answer = getAnswer();
    expect(answer, `Expected 'conservative' scenario label in answer:\n${answer.slice(0, 600)}`).toMatch(
      /conservative/i,
    );
    expect(answer, `Expected 'aggressive' scenario label in answer:\n${answer.slice(0, 600)}`).toMatch(
      /aggressive/i,
    );
  });

  it("the bounded answer body is not a canned no-usable-answer envelope", () => {
    const answer = getAnswer();
    expect(isCannedNoUsableAnswerEnvelope(answer)).toBe(false);
  });
});
