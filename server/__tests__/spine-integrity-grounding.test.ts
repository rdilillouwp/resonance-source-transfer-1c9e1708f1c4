/**
 * Tests for Task #560 — Spine Integrity Gate Grounding Fixes.
 *
 * Covers:
 *   1. Abstract multi-domain questions where spine vocabulary naturally diverges from user input.
 *   2. Medium-overlap soft-pass path (degraded verdict, not fail).
 *   3. Hard-fail preserved for truly thin/hallucinated spines with zero overlap.
 *   4. Evidence/factual phases still enforce strict grounding.
 *   5. Existing phase_6 analytical route passes with a substantive (≥3-entity) spine.
 */
import { describe, it, expect } from "vitest";
import { validateSpineIntegrity } from "../lib/runtime/spine-generator";

// ---------------------------------------------------------------------------
// Fixture: abstract multi-domain input (legal/reputational risk question)
// This is the class of question that caused session-73 failures.
// The user's words: "legal", "reputational", "market", "positioning"
// The spine's words: analysis concepts — "liability", "exposure", "brand", "stakeholder", etc.
// Zero or near-zero literal overlap is expected and CORRECT.
// ---------------------------------------------------------------------------

const ABSTRACT_LEGAL_REP_INPUT =
  "What are the legal and reputational risks of this strategic decision for our market positioning?";

const SUBSTANTIVE_ABSTRACT_SPINE =
  "Liability exposure under applicable regulatory frameworks is elevated given the proposed transaction structure. " +
  "Brand equity erosion risk is significant if stakeholder perception shifts adversely following disclosure. " +
  "Competitive landscape repositioning may accelerate if the decision triggers regulatory scrutiny. " +
  "Mitigation requires proactive stakeholder engagement and transparent governance communication. " +
  "Overall exposure warrants board-level review before commitment.";

// Thin spine: only 1-2 meaningful entities (barely any content)
const THIN_ABSTRACT_SPINE = "Analysis done.";

// Truly thin + zero-overlap spine: only 2 meaningful words, none from the input domain
// "done" and "okay" are not in the input, and spineEntities.size < SUBSTANTIVE_SPINE_MIN_ENTITIES (3)
const ZERO_OVERLAP_THIN_SPINE = "Done okay.";

// ---------------------------------------------------------------------------
// 1. Analytical pass: substantive spine, abstract input → should PASS (no block)
// ---------------------------------------------------------------------------

describe("Task-560: Substantive analytical spine passes grounding gate", () => {
  it("abstract legal/reputational question with high-abstraction spine returns passed=true", () => {
    const result = validateSpineIntegrity(
      SUBSTANTIVE_ABSTRACT_SPINE,
      ABSTRACT_LEGAL_REP_INPUT,
      [],
      false,
    );
    expect(result.passed).toBe(true);
    expect(result.enforcement_verdict).toBe("pass");
  });

  it("analytical spine with ≥3 entities passes even when entity overlap is zero", () => {
    const result = validateSpineIntegrity(
      SUBSTANTIVE_ABSTRACT_SPINE,
      ABSTRACT_LEGAL_REP_INPUT,
      [],
      false,
    );
    expect(result.entityGroundingPassed).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 2. Medium-overlap soft-pass: some overlap but below 10% threshold, substantive spine
// → should return degraded (not fail) so enforcement gate does not block REQUIRED phases
// ---------------------------------------------------------------------------

describe("Task-560: Medium-overlap path returns degraded, not fail", () => {
  it("thin spine (1-2 entities) with partial overlap on non-evidence route returns degraded", () => {
    // Soft-demote conditions: spineEntities < 3, entityOverlapRatio > 0 and < 10%,
    // enforceEntityGrounding = false, no contradiction.
    // Input has 15 meaningful entities; spine has 2 ("liability", "present") — 1 overlaps
    // → overlap = 1/15 ≈ 6.7% which is below the 10% threshold but above zero.
    const longSpecificInput =
      "Should our company pursue litigation settlement negotiation arbitration mediation " +
      "regarding contractual breach damages indemnification penalties liability exposure?";
    const thinPartialSpine = "Liability present.";

    const result = validateSpineIntegrity(
      thinPartialSpine,
      longSpecificInput,
      [],
      false,
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("degraded");
    expect(result.entityGroundingPassed).toBe(false);
    expect(result.contradictionDetected).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 3. Hard fail preserved: zero overlap AND thin/empty spine (truly hallucinated)
// ---------------------------------------------------------------------------

describe("Task-560: Hard fail preserved for genuinely thin or hallucinated spines", () => {
  it("thin spine ('Analysis done.') with zero overlap on long input is not pass", () => {
    const result = validateSpineIntegrity(
      THIN_ABSTRACT_SPINE,
      ABSTRACT_LEGAL_REP_INPUT,
      [],
      false,
    );
    expect(result.passed).toBe(false);
  });

  it("zero-overlap thin spine (< 3 entities, zero overlap) hard-fails", () => {
    // ZERO_OVERLAP_THIN_SPINE has < 3 entities and no overlap with the long abstract input
    const result = validateSpineIntegrity(
      ZERO_OVERLAP_THIN_SPINE,
      ABSTRACT_LEGAL_REP_INPUT,
      [],
      false,
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("fail");
  });
});

// ---------------------------------------------------------------------------
// 4. Evidence/factual phases still enforce strict grounding
// ---------------------------------------------------------------------------

describe("Task-560: Evidence phases retain strict enforcement", () => {
  it("evidence phase with completely unrelated substantive spine fails when enforceEntityGrounding=true", () => {
    // This spine is substantive (many entities) but shares zero vocabulary with the input.
    // The input is about a sports career decision; the spine discusses cooking techniques.
    const offTopicSpine =
      "Fermentation temperature controls acidity during sourdough preparation. " +
      "Emulsification requires precise lecithin ratios for sauce stability. " +
      "Maillard reaction produces browning compounds from protein degradation. " +
      "Caramelization threshold varies with sucrose concentration and moisture content.";
    const sportsCareerInput =
      "Should I retire from professional basketball and pursue coaching instead?";
    const result = validateSpineIntegrity(
      offTopicSpine,
      sportsCareerInput,
      [],
      true,
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("fail");
  });

  it("evidence phase passes when spine shares entities with user input", () => {
    const factualSpine =
      "The acquisition decision carries legal risk under antitrust regulation. " +
      "Company liability exposure is elevated. Reputational factors are material. " +
      "Market positioning analysis confirms strategic risk is present.";
    const factualInput =
      "What are the legal and reputational risks of our company acquisition for market positioning?";
    const result = validateSpineIntegrity(
      factualSpine,
      factualInput,
      [],
      true,
    );
    expect(result.passed).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 5. Phase 6 analytical route: low-entity-count fallback spine (3–4 entities) passes
// Session 73 scenario: phase_6 spine used first-sentence fallback producing sparse entity set
// ---------------------------------------------------------------------------

describe("Task-560: Phase 6 thin-but-real analytical spine passes with lowered threshold", () => {
  it("4-entity analytical spine (first-sentence fallback) passes on non-evidence route", () => {
    const thinButRealSpine =
      "Strategic liability mitigation requires immediate governance action. " +
      "Stakeholder communication framework should prioritize transparency.";
    const result = validateSpineIntegrity(
      thinButRealSpine,
      ABSTRACT_LEGAL_REP_INPUT,
      [],
      false,
    );
    expect(result.passed).toBe(true);
  });

  it("1-entity spine does not bypass grounding check (too thin to trust)", () => {
    // Only one meaningful entity: "done" (4 chars, not a stopword). Spine too thin for bypass.
    const oneEntitySpine = "Done.";
    const result = validateSpineIntegrity(
      oneEntitySpine,
      ABSTRACT_LEGAL_REP_INPUT,
      [],
      false,
    );
    expect(result.passed).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 6. Short-input bypass is preserved (≤4 input entities always passes)
// ---------------------------------------------------------------------------

describe("Task-560: Short-input bypass is unchanged", () => {
  it("short user input (≤4 meaningful words) always passes grounding", () => {
    const result = validateSpineIntegrity(
      "Analysis complete. No relevant findings.",
      "help",
      [],
      false,
    );
    expect(result.passed).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 7. Contradiction detection still produces blocking verdicts (regression guard)
// Validates that grounding soft-demote does NOT inadvertently bypass contradiction
// enforcement — contradictions must still result in !passed and degraded verdict.
// ---------------------------------------------------------------------------

describe("Task-560: Contradiction detection is unaffected by grounding changes", () => {
  it("spine that contradicts a prior conclusion returns passed=false with degraded verdict", () => {
    const contradictingSpine =
      "The decision is not recommended given the low risk and minimal risk profile. " +
      "Current situation warrants conservative approach rather than aggressive posture.";
    const priorConclusion = "The investment is high risk and risky given current volatility.";
    const result = validateSpineIntegrity(
      contradictingSpine,
      "Should I invest in this high-risk volatile asset?",
      [priorConclusion],
      false,
    );
    expect(result.passed).toBe(false);
    expect(result.contradictionDetected).toBe(true);
    expect(result.enforcement_verdict).toBe("degraded");
  });

  it("contradiction on a grounded spine is NOT classified as grounding soft-demote (must block REQUIRED phases)", () => {
    const contradictingSpine =
      "The decision is not recommended given the low risk profile. " +
      "Minimal risk exposure means conservative approach is appropriate.";
    const priorConclusion = "This venture is high risk and dangerous given market volatility.";
    const result = validateSpineIntegrity(
      contradictingSpine,
      "Should I invest in this high-risk volatile asset?",
      [priorConclusion],
      false,
    );
    // Contradiction means entityGroundingPassed=true (spine is substantive)
    // but contradictionDetected=true → not a grounding soft-demote
    const isGroundingSoftDemote =
      result.enforcement_verdict === "degraded" &&
      !result.contradictionDetected &&
      !result.entityGroundingPassed;
    expect(result.contradictionDetected).toBe(true);
    expect(isGroundingSoftDemote).toBe(false);
  });
});
