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

  it("zero-overlap thin spine (< 3 entities, zero overlap) soft-demotes to degraded on non-evidence phase", () => {
    // Task-584 fix: removing entityOverlapRatio > 0 requirement means thin spines with zero
    // overlap on non-evidence phases now soft-demote to "degraded" (not "fail") because
    // the grounding failure is abstraction-distance, not concrete fabrication.
    // ZERO_OVERLAP_THIN_SPINE = "Done okay." — 2 entities {done, okay}, no concrete specifics.
    const result = validateSpineIntegrity(
      ZERO_OVERLAP_THIN_SPINE,
      ABSTRACT_LEGAL_REP_INPUT,
      [],
      false,
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("degraded");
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

// ---------------------------------------------------------------------------
// Task-584: New tests A–D — zero-overlap soft-demote, unsupported concretes,
// phaseGroundingMode parameter, evidence-route hard-fail preserved.
// ---------------------------------------------------------------------------

describe("Task-584 Test-A: phase_1 production failure scenario — thin fallback spine, zero overlap → degraded", () => {
  // Reproduces the session-77 failure: extractFirstSentencePerSection fallback produced
  // a spine with only 1–2 meaningful entities (e.g., heading text or a very short first
  // sentence). That spine had 0% entity overlap with the specific user input. Under the
  // old code, the groundingSoftDemote condition required entityOverlapRatio > 0, so it
  // hard-failed. Under the new code, the requirement is removed — the grounding failure
  // is classified as abstraction-distance, and the verdict is "degraded" (advisory only).
  //
  // Thin spines for this test (≤2 entities, simulating fallback output from heading-only section):
  //   "Concern identified." → extractEntities → {concern, identified} = 2 entities
  //   "Analysis reveals." → extractEntities → {reveals} = 1 entity (analysis is a stopword)
  const LIFE_DECISION_INPUT =
    "Should I leave my current job for a new role at a different company given my family commitments?";

  it("thin fallback spine (2 entities, 0% overlap) on abstract_reasoning phase → degraded (not fail)", () => {
    const result = validateSpineIntegrity(
      "Concern identified.",
      LIFE_DECISION_INPUT,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("degraded");
    const isGroundingSoftDemote =
      result.enforcement_verdict === "degraded" &&
      !result.contradictionDetected &&
      !result.entityGroundingPassed;
    expect(isGroundingSoftDemote).toBe(true);
  });

  it("thin fallback spine (2 entities, 0% overlap) on mixed phase → degraded (not fail)", () => {
    const result = validateSpineIntegrity(
      "Concern identified.",
      LIFE_DECISION_INPUT,
      [],
      false,
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("degraded");
  });

  it("substantive abstract spine (21 entities) still passes via spineIsSubstantive bypass (regression)", () => {
    const substantiveSpine =
      "Adversarial pressure reveals structural instability in the constraint hierarchy. " +
      "Cognitive modeling confirms bounded rationality limits are active. " +
      "Consequence simulation shows trajectory reversal probability is elevated.";
    const result = validateSpineIntegrity(
      substantiveSpine,
      LIFE_DECISION_INPUT,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.passed).toBe(true);
    expect(result.enforcement_verdict).toBe("pass");
  });
});

describe("Task-584 Test-B: evidence phase (strict_evidence) with zero overlap → fail preserved", () => {
  const ABSTRACT_REASONING_SPINE =
    "Adversarial pressure reveals constraint hierarchy tensions. " +
    "Cognitive load confirms bounded rationality applies. " +
    "Trajectory analysis shows reversal probability is elevated.";

  const LIFE_DECISION_INPUT =
    "Should I leave my current job for a new role at a different company given family commitments?";

  it("evidence route (enforceEntityGrounding=true) preserves hard-fail for zero-overlap spine", () => {
    const result = validateSpineIntegrity(
      ABSTRACT_REASONING_SPINE,
      LIFE_DECISION_INPUT,
      [],
      true,
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("fail");
  });

  it("phaseGroundingMode=strict_evidence preserves hard-fail for zero-overlap spine", () => {
    const result = validateSpineIntegrity(
      ABSTRACT_REASONING_SPINE,
      LIFE_DECISION_INPUT,
      [],
      false,
      "strict_evidence",
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("fail");
  });
});

describe("Task-584 Test-C: thin spine (1–2 entities, 0% overlap) on non-evidence phase → degraded", () => {
  const LONG_SPECIFIC_INPUT =
    "Should our company pursue litigation settlement negotiation arbitration mediation " +
    "regarding contractual breach damages indemnification penalties liability exposure?";

  it("1-entity spine with zero overlap on non-evidence phase returns degraded (not fail)", () => {
    const result = validateSpineIntegrity(
      "Done.",
      LONG_SPECIFIC_INPUT,
      [],
      false,
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("degraded");
  });

  it("2-entity thin spine with zero overlap on non-evidence phase returns degraded (not fail)", () => {
    const result = validateSpineIntegrity(
      "Done okay.",
      LONG_SPECIFIC_INPUT,
      [],
      false,
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("degraded");
  });

  it("zero-entity spine (empty content) is still a hard-fail on any phase", () => {
    const result = validateSpineIntegrity(
      "",
      LONG_SPECIFIC_INPUT,
      [],
      false,
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("fail");
  });
});

describe("Task-584 Test-D: spine with unsupported concrete entities → hard-fail even on non-evidence phase", () => {
  // The detectUnsupportedConcreteEntities guard fires only when grounding has already failed
  // (entityGroundingPassed=false). A thin spine (< 3 entities) is used so grounding fails
  // first, then the concrete-entity guard determines soft-demote vs hard-fail.
  // Substantive spines (≥3 entities) bypass grounding entirely — unaffected by this guard.
  const USER_INPUT_NO_MONEY =
    "Should I leave my current job for a new role at a different company given family commitments?";

  it("thin spine with dollar amount not in user input: hard-fail (concrete guard blocks soft-demote)", () => {
    // "$500,000 indicated." → spineEntities: {indicated} = 1 entity after stripping $-amount
    // grounding fails (1 entity, 0% overlap), detectUnsupportedConcreteEntities → true → hard-fail
    const result = validateSpineIntegrity(
      "$500,000 indicated.",
      USER_INPUT_NO_MONEY,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("fail");
  });

  it("thin spine with percentage not in user input: hard-fail (concrete guard blocks soft-demote)", () => {
    // "72% indicated." → spineEntities: {indicated} = 1 entity; 72% not in input → hard-fail
    const result = validateSpineIntegrity(
      "72% indicated.",
      USER_INPUT_NO_MONEY,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("fail");
  });

  it("thin spine with no concrete specifics: soft-demotes to degraded (abstraction-distance)", () => {
    // "Concern identified." → 2 entities, no monetary/pct/quotes → soft-demote → degraded
    const result = validateSpineIntegrity(
      "Concern identified.",
      USER_INPUT_NO_MONEY,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("degraded");
  });

  it("substantive abstract spine (≥3 entities) bypasses grounding check entirely", () => {
    // Substantive spines (spineIsSubstantive=true) pass before the concrete-entity guard runs.
    const abstractSpine =
      "Constraint hierarchy reveals financial ceiling dominates the decision space. " +
      "Adversarial pressure confirms reversal is structurally difficult.";
    const result = validateSpineIntegrity(
      abstractSpine,
      USER_INPUT_NO_MONEY,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.passed).toBe(true);
    expect(result.enforcement_verdict).toBe("pass");
  });
});

describe("Task-584 Test-E: named entity guard — org-suffix and multi-word proper nouns", () => {
  // detectUnsupportedConcreteEntities fires for:
  //   (a) org-suffix patterns: "Tesla Inc.", "Boeing Corp.", etc.
  //   (b) multi-word capitalized sequences (5+ chars each) not in user input and not in analysis allowlist.
  // Input has 6 entities so shortInputBypass (≤4 entities) does not apply.
  const INPUT_NO_COMPANY =
    "Should I accept the acquisition offer from the private equity firm?";

  it("thin spine introducing 'Tesla Inc.' not in user input → hard-fail", () => {
    // "Tesla." → spineEntities: {tesla} = 1 entity → thin; "Tesla Inc." triggers org-suffix guard
    const result = validateSpineIntegrity(
      "Tesla Inc. indicated.",
      INPUT_NO_COMPANY,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("fail");
  });

  it("thin spine introducing 'Boeing Ltd.' not in user input → hard-fail", () => {
    // "Boeing Ltd. indicated." → {boeing, indicated} = 2 entities ("ltd" = 3 chars, filtered)
    // Thin spine + org suffix guard fires → hard-fail
    const result = validateSpineIntegrity(
      "Boeing Ltd. indicated.",
      INPUT_NO_COMPANY,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("fail");
  });

  it("substantive spine with org suffix (≥3 entities) bypasses grounding — no hard-fail", () => {
    // "Boeing Corp. indicated." → {boeing, corp, indicated} = 3 entities → spineIsSubstantive
    // spineIsSubstantive bypasses the grounding check entirely, so no hard-fail occurs.
    const result = validateSpineIntegrity(
      "Boeing Corp. indicated.",
      INPUT_NO_COMPANY,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.enforcement_verdict).toBe("pass");
  });

  it("thin spine with org suffix PRESENT in user input → soft-demote (not hard-fail)", () => {
    // If the user explicitly mentions "Acme LLC", the guard should not fire.
    const inputMentionsAcme = "Should I accept the offer from Acme LLC to acquire my startup?";
    const result = validateSpineIntegrity(
      "Acme LLC indicated.",
      inputMentionsAcme,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.enforcement_verdict).not.toBe("fail");
  });

  it("thin spine with no org suffix and no concrete markers → soft-demote to degraded", () => {
    const result = validateSpineIntegrity(
      "Concern identified.",
      INPUT_NO_COMPANY,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("degraded");
  });

  it("thin spine with multi-word proper noun (Tesla Motors) not in input → hard-fail", () => {
    // spineEntities: {tesla, motors} = 2 → thin; multiCapRe fires on "Tesla Motors"
    // "tesla motors" not in ANALYSIS_PHRASE_ALLOWLIST and not in input → hard-fail
    const result = validateSpineIntegrity(
      "Tesla Motors.",
      INPUT_NO_COMPANY,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("fail");
  });

  it("thin spine with allowlisted multi-word analysis phrase (Adversarial Challenge) → soft-demote not hard-fail", () => {
    // "Adversarial Challenge" IS in ANALYSIS_PHRASE_ALLOWLIST → multiCapRe does not flag it
    // Result: soft-demote to degraded (grounding failed but no concrete fabrication detected)
    const result = validateSpineIntegrity(
      "Adversarial Challenge.",
      INPUT_NO_COMPANY,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.enforcement_verdict).not.toBe("fail");
    expect(result.enforcement_verdict).toBe("degraded");
  });

  it("thin spine with multi-word name present in user input → not hard-fail", () => {
    const inputMentionsTesla = "Should I accept Tesla Motors offer or the private equity firm offer?";
    const result = validateSpineIntegrity(
      "Tesla Motors.",
      inputMentionsTesla,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.enforcement_verdict).not.toBe("fail");
  });

  it("thin spine: single proper noun at sentence start not in input → hard-fail", () => {
    // "Boeing concerns." → {boeing, concerns} = 2 entities → thin (< 3, not substantive)
    // sentenceStartCapRe fires on "Boeing" (6 chars); "boeing" not in ANALYSIS_WORD_ALLOWLIST → hard-fail
    const result = validateSpineIntegrity(
      "Boeing concerns.",
      INPUT_NO_COMPANY,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("fail");
  });

  it("thin spine: RESONANCE analysis term at sentence start → soft-demote, not hard-fail", () => {
    // "Adversarial instability." → {adversarial, instability} = 2 entities → thin
    // sentenceStartCapRe fires on "Adversarial" (11 chars); "adversarial" IS in ANALYSIS_WORD_ALLOWLIST → allowed
    // No concretes, no contradiction → groundingSoftDemote = true → degraded, not fail
    const result = validateSpineIntegrity(
      "Adversarial instability.",
      INPUT_NO_COMPANY,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.enforcement_verdict).not.toBe("fail");
    expect(result.enforcement_verdict).toBe("degraded");
  });

  it("thin spine: single proper noun mid-sentence not in input → hard-fail", () => {
    // "risk from Boeing." → {risk, boeing} = 2 entities → thin
    // midSentenceCapRe fires: "Boeing" follows "from" (m=lowercase); "boeing" not in allowlist → hard-fail
    const result = validateSpineIntegrity(
      "risk from Boeing.",
      INPUT_NO_COMPANY,
      [],
      false,
      "abstract_reasoning",
    );
    expect(result.passed).toBe(false);
    expect(result.enforcement_verdict).toBe("fail");
  });
});
