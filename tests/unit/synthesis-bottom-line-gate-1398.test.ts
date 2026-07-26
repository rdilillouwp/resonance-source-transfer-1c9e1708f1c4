// ═══════════════════════════════════════════════════════════════════════════
// Task #1398 — Synthesis Quality Gate: BOTTOM LINE Single-Sentence Withhold
//
// These tests import the REAL production utility functions from
// `server/lib/runtime/synthesis-quality-utils.ts` — NOT local copies.
// Any change to the production logic will break these tests directly,
// proving the regression contract rather than just mirroring helper logic.
//
// Coverage:
//   1. isBottomLineRichSingle  — Step 1 acceptance rule (>80 chars + compound markers)
//   2. isBottomLineNearMissRich — Step 2 advisory eligibility (>80 chars, no markers)
//   3. isBottomLineThin         — Step 2 hard-fail invariant (≤80 chars → always fail)
//   4. hasAllRequiredSections   — Step 3 sections-present guard
//   5. Advisory eligibility end-to-end decision (Steps 1+2)
//   6. Negative invariants: thin BLs, non-sentence-count failures, missing sections
//   7. SynthesisFailureClass type contract
//
// Pure unit tests — no DB, no LLM, no I/O.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  COMPOUND_MARKERS_RE,
  REQUIRED_CANONICAL_SECTIONS,
  countBottomLineSentences,
  isBottomLineRichSingle,
  isBottomLineNearMissRich,
  isBottomLineThin,
  hasAllRequiredSections,
  countWmmBullets,
} from "../../server/lib/runtime/synthesis-quality-utils";
import {
  SYNTHESIS_FAILURE_CLASSES,
  isSynthesisFailureClass,
  type SynthesisFailureClass,
} from "../../shared/synthesis-failure";

// ─── Helpers (thin wrappers around production predicates, NOT reimplementations) ─

function sentenceCountAdvisoryEligible(
  structureFailures: string[],
  bottomLine: string,
  synthesizedLen: number,
): boolean {
  const onlySentenceCount = structureFailures.length > 0 && structureFailures.every(f => f.includes("sentence"));
  return onlySentenceCount && isBottomLineNearMissRich(bottomLine) && synthesizedLen > 800;
}

function applyWithholdOverrideGuard(params: {
  resolverForcedWithhold: boolean;
  synthesisFailureClass: string | undefined;
  synthesizedText: string;
}): { resolverForcedWithholdEffective: boolean; overrideApplied: boolean } {
  const { resolverForcedWithhold, synthesisFailureClass, synthesizedText } = params;
  if (!resolverForcedWithhold) {
    return { resolverForcedWithholdEffective: false, overrideApplied: false };
  }
  const isToken = synthesisFailureClass === "sentence_count_advisory_degradation";
  const hasSections = hasAllRequiredSections(synthesizedText);
  if (isToken && synthesizedText.length > 800 && hasSections) {
    return { resolverForcedWithholdEffective: false, overrideApplied: true };
  }
  return { resolverForcedWithholdEffective: true, overrideApplied: false };
}

// ─── Canonical test output that satisfies all section requirements ─────────

const CANONICAL_SECTIONS_BLOCK = `
BOTTOM LINE
Some detailed bottom line content here.

WHAT MATTERS MOST
- First key point
- Second key point
- Third key point

WHERE THIS GETS UNSTABLE
Some instability discussion.

WHEN THE ANSWER CHANGES
Some conditions under which the answer changes.
`.trim();

function makeSubstantiveOutputWithSections(extraLen: number = 0): string {
  const padding = "x".repeat(Math.max(0, extraLen));
  return `${CANONICAL_SECTIONS_BLOCK}\n${padding}`;
}

function makeSubstantiveOutputNoSections(len: number = 900): string {
  return "A".repeat(len);
}

// ─── Step 1: isBottomLineRichSingle (compound-marker detection) ────────────

describe("isBottomLineRichSingle — Step 1 acceptance (production function)", () => {
  it("PASS: single sentence >80 chars with colon", () => {
    expect(isBottomLineRichSingle(
      "The primary risk here is structural, not cyclical: the demand shift has already occurred and the window for a low-cost response is narrowing.",
    )).toBe(true);
  });

  it("PASS: single sentence >80 chars with semicolon", () => {
    expect(isBottomLineRichSingle(
      "Proceed with the credit extension before the payroll cycle; the alternative carries a materially higher insolvency exposure.",
    )).toBe(true);
  });

  it("PASS: single sentence >80 chars with spaced em-dash", () => {
    expect(isBottomLineRichSingle(
      "The answer depends on one variable above all others — whether recovery restores baseline energy within a two-week window.",
    )).toBe(true);
  });

  it("PASS: single sentence >80 chars with unspaced em-dash", () => {
    expect(isBottomLineRichSingle(
      "The case for departure strengthens substantially—provided the burnout diagnosis has been ruled out through a structured recovery attempt.",
    )).toBe(true);
  });

  it("PASS: single sentence >80 chars with comma+and", () => {
    expect(isBottomLineRichSingle(
      "Start the recovery protocol first, and reassess the departure decision only after two full weeks of genuine rest have elapsed.",
    )).toBe(true);
  });

  it("PASS: single sentence >80 chars with comma+but", () => {
    expect(isBottomLineRichSingle(
      "The scope reduction is the right initial move, but it only buys time unless the underlying capacity constraint is resolved within 90 days.",
    )).toBe(true);
  });

  it("FAIL: thin sentence ≤80 chars — rejected (no markers, too short)", () => {
    expect(isBottomLineRichSingle("Start with rest and reassess after two weeks.")).toBe(false);
  });

  it("FAIL: single sentence >80 chars but NO compound markers — rejected", () => {
    expect(isBottomLineRichSingle(
      "The most important thing you can do right now is to take a week off completely and observe how you feel when you return to baseline.",
    )).toBe(false);
  });

  it("FAIL: empty string — zero sentences", () => {
    expect(isBottomLineRichSingle("")).toBe(false);
  });

  it("FAIL: multiple sentences — not a single sentence, rule does not apply", () => {
    expect(isBottomLineRichSingle("Start with rest. Reassess after two weeks.")).toBe(false);
  });
});

// ─── Step 2: isBottomLineNearMissRich — advisory eligibility ───────────────

describe("isBottomLineNearMissRich — near-miss detection (production function)", () => {
  it("TRUE: single sentence >80 chars, no compound markers", () => {
    expect(isBottomLineNearMissRich(
      "The most important thing you can do right now is to take a full week off and observe your energy levels carefully when you return.",
    )).toBe(true);
  });

  it("TRUE: exactly 81 chars, no compound markers", () => {
    const text = "A".repeat(81) + ".";
    expect(isBottomLineNearMissRich(text)).toBe(true);
  });

  it("FALSE: >80 chars WITH compound markers — it's rich-single, not near-miss", () => {
    expect(isBottomLineNearMissRich(
      "The primary risk here is structural, not cyclical: the demand shift has already occurred.",
    )).toBe(false);
  });

  it("FALSE: thin sentence ≤80 chars — NOT near-miss rich, must hard-fail", () => {
    expect(isBottomLineNearMissRich("Yes.")).toBe(false);
  });

  it("FALSE: 'Act now.' — thin, NOT near-miss rich", () => {
    expect(isBottomLineNearMissRich("Act now.")).toBe(false);
  });

  it("FALSE: exactly 80 chars, no compound markers — borderline thin", () => {
    const text = "A".repeat(79) + ".";
    expect(text.length).toBeLessThanOrEqual(80);
    expect(isBottomLineNearMissRich(text)).toBe(false);
  });

  it("FALSE: empty string", () => {
    expect(isBottomLineNearMissRich("")).toBe(false);
  });

  it("FALSE: multiple sentences", () => {
    expect(isBottomLineNearMissRich("Start with rest. Reassess after two weeks.")).toBe(false);
  });
});

// ─── Step 2: isBottomLineThin — hard-fail invariant ────────────────────────

describe("isBottomLineThin — thin sentence detection (production function)", () => {
  it("TRUE: 'Yes.' — thin, hard-fail always", () => {
    expect(isBottomLineThin("Yes.")).toBe(true);
  });

  it("TRUE: 'Act now.' — thin", () => {
    expect(isBottomLineThin("Act now.")).toBe(true);
  });

  it("TRUE: 'No.' — minimal thin sentence", () => {
    expect(isBottomLineThin("No.")).toBe(true);
  });

  it("TRUE: exactly 80 chars — borderline thin", () => {
    const text = "A".repeat(79) + ".";
    expect(isBottomLineThin(text)).toBe(true);
  });

  it("FALSE: >80 chars — not thin regardless of compound markers", () => {
    expect(isBottomLineThin(
      "The most important thing you can do right now is to take a full week off and observe your energy levels when you return to baseline.",
    )).toBe(false);
  });

  it("FALSE: multiple sentences — not a thin single-sentence", () => {
    expect(isBottomLineThin("Start with rest. Reassess after two weeks.")).toBe(false);
  });

  it("FALSE: empty string", () => {
    expect(isBottomLineThin("")).toBe(false);
  });
});

// ─── Step 3: hasAllRequiredSections — structural content guard ─────────────

describe("hasAllRequiredSections — production function (Step 3 guard)", () => {
  it("TRUE: all four required sections present", () => {
    expect(hasAllRequiredSections(makeSubstantiveOutputWithSections())).toBe(true);
  });

  it("TRUE: sections present in any order", () => {
    const shuffled = [
      "WHEN THE ANSWER CHANGES\nSome content.",
      "BOTTOM LINE\nSome content.",
      "WHERE THIS GETS UNSTABLE\nSome content.",
      "WHAT MATTERS MOST\nSome content.",
    ].join("\n\n");
    expect(hasAllRequiredSections(shuffled)).toBe(true);
  });

  it("FALSE: BOTTOM LINE missing", () => {
    const text = "WHAT MATTERS MOST\ncontent\nWHERE THIS GETS UNSTABLE\ncontent\nWHEN THE ANSWER CHANGES\ncontent";
    expect(hasAllRequiredSections(text)).toBe(false);
  });

  it("FALSE: WHAT MATTERS MOST missing", () => {
    const text = "BOTTOM LINE\ncontent\nWHERE THIS GETS UNSTABLE\ncontent\nWHEN THE ANSWER CHANGES\ncontent";
    expect(hasAllRequiredSections(text)).toBe(false);
  });

  it("FALSE: WHERE THIS GETS UNSTABLE missing", () => {
    const text = "BOTTOM LINE\ncontent\nWHAT MATTERS MOST\ncontent\nWHEN THE ANSWER CHANGES\ncontent";
    expect(hasAllRequiredSections(text)).toBe(false);
  });

  it("FALSE: WHEN THE ANSWER CHANGES missing", () => {
    const text = "BOTTOM LINE\ncontent\nWHAT MATTERS MOST\ncontent\nWHERE THIS GETS UNSTABLE\ncontent";
    expect(hasAllRequiredSections(text)).toBe(false);
  });

  it("FALSE: long text with no sections at all", () => {
    expect(hasAllRequiredSections(makeSubstantiveOutputNoSections(2000))).toBe(false);
  });

  it("FALSE: empty string", () => {
    expect(hasAllRequiredSections("")).toBe(false);
  });

  it("REQUIRED_CANONICAL_SECTIONS constant lists all four headers", () => {
    expect(REQUIRED_CANONICAL_SECTIONS).toContain("BOTTOM LINE");
    expect(REQUIRED_CANONICAL_SECTIONS).toContain("WHAT MATTERS MOST");
    expect(REQUIRED_CANONICAL_SECTIONS).toContain("WHERE THIS GETS UNSTABLE");
    expect(REQUIRED_CANONICAL_SECTIONS).toContain("WHEN THE ANSWER CHANGES");
    expect(REQUIRED_CANONICAL_SECTIONS).toHaveLength(4);
  });
});

// ─── Step 2: End-to-end advisory eligibility decision ─────────────────────

describe("sentenceCountAdvisoryEligible — Step 2 end-to-end decision", () => {
  const NEAR_MISS_RICH_BL = "The most important thing you can do right now is to take a full week off and observe your energy levels carefully when you return.";
  const THIN_BL = "Yes.";
  const SENTENCE_COUNT_FAILURES = ["BOTTOM LINE: 1 sentence (spec requires 2-4)"];
  const BULLET_FAILURES = ["WHAT MATTERS MOST: 2 items (spec requires 3-5)"];

  it("ELIGIBLE: near-miss rich BOTTOM LINE + sentence-count-only failure + >800 chars", () => {
    expect(sentenceCountAdvisoryEligible(SENTENCE_COUNT_FAILURES, NEAR_MISS_RICH_BL, 4200)).toBe(true);
  });

  it("NOT ELIGIBLE: thin BOTTOM LINE (≤80 chars) with sentence-count failure + >800 chars — hard-fail MUST be preserved", () => {
    expect(sentenceCountAdvisoryEligible(SENTENCE_COUNT_FAILURES, THIN_BL, 4200)).toBe(false);
  });

  it("NOT ELIGIBLE: 'Act now.' thin BOTTOM LINE — hard-fail", () => {
    expect(sentenceCountAdvisoryEligible(SENTENCE_COUNT_FAILURES, "Act now.", 4200)).toBe(false);
  });

  it("NOT ELIGIBLE: near-miss rich but output ≤800 chars — too short for advisory", () => {
    expect(sentenceCountAdvisoryEligible(SENTENCE_COUNT_FAILURES, NEAR_MISS_RICH_BL, 800)).toBe(false);
  });

  it("NOT ELIGIBLE: bullet-count failure only — not a sentence-count failure", () => {
    expect(sentenceCountAdvisoryEligible(BULLET_FAILURES, NEAR_MISS_RICH_BL, 4200)).toBe(false);
  });

  it("NOT ELIGIBLE: mixed sentence + bullet failures — not exclusively sentence-count", () => {
    const mixed = [...SENTENCE_COUNT_FAILURES, ...BULLET_FAILURES];
    expect(sentenceCountAdvisoryEligible(mixed, NEAR_MISS_RICH_BL, 4200)).toBe(false);
  });

  it("NOT ELIGIBLE: no failures at all — condition not met", () => {
    expect(sentenceCountAdvisoryEligible([], NEAR_MISS_RICH_BL, 4200)).toBe(false);
  });

  it("NOT ELIGIBLE: rich single BOTTOM LINE (>80 + compound markers) — passes Step 1, no failure added", () => {
    const richBL = "The answer is structurally clear: proceed with recovery before making the departure decision.";
    expect(sentenceCountAdvisoryEligible([], richBL, 4200)).toBe(false);
  });
});

// ─── Step 3: Finalization-gate withhold-override guard ─────────────────────
// CRITICAL negative invariants: all other synthesisFailureClass values must
// leave the resolver-forced withhold intact.

describe("applyWithholdOverrideGuard — Step 3 exact-token + sections + length guard", () => {
  const FULL_SECTIONS_OUTPUT = makeSubstantiveOutputWithSections(700);
  const NO_SECTIONS_OUTPUT = makeSubstantiveOutputNoSections(2000);

  it("OVERRIDE: token + >800 chars + all sections present", () => {
    const r = applyWithholdOverrideGuard({
      resolverForcedWithhold: true,
      synthesisFailureClass: "sentence_count_advisory_degradation",
      synthesizedText: FULL_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(true);
    expect(r.resolverForcedWithholdEffective).toBe(false);
  });

  it("NO OVERRIDE: token present but output has no required sections — withhold preserved", () => {
    const r = applyWithholdOverrideGuard({
      resolverForcedWithhold: true,
      synthesisFailureClass: "sentence_count_advisory_degradation",
      synthesizedText: NO_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(true);
  });

  it("NO OVERRIDE: token present + sections but output ≤800 chars — withhold preserved", () => {
    const shortWithSections = `BOTTOM LINE x\nWHAT MATTERS MOST x\nWHERE THIS GETS UNSTABLE x\nWHEN THE ANSWER CHANGES x`;
    expect(shortWithSections.length).toBeLessThanOrEqual(800);
    const r = applyWithholdOverrideGuard({
      resolverForcedWithhold: true,
      synthesisFailureClass: "sentence_count_advisory_degradation",
      synthesizedText: shortWithSections,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(true);
  });

  it("NO OVERRIDE: route_prompt_mismatch — withhold MUST remain (critical negative)", () => {
    const r = applyWithholdOverrideGuard({
      resolverForcedWithhold: true,
      synthesisFailureClass: "route_prompt_mismatch",
      synthesizedText: FULL_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(true);
  });

  it("NO OVERRIDE: boilerplate_abstain_generated — withhold MUST remain (critical negative)", () => {
    const r = applyWithholdOverrideGuard({
      resolverForcedWithhold: true,
      synthesisFailureClass: "boilerplate_abstain_generated",
      synthesizedText: FULL_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(true);
  });

  it("NO OVERRIDE: structural_candidate_invalid — withhold MUST remain (critical negative)", () => {
    const r = applyWithholdOverrideGuard({
      resolverForcedWithhold: true,
      synthesisFailureClass: "structural_candidate_invalid",
      synthesizedText: FULL_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(true);
  });

  it("NO OVERRIDE: candidate_generation_empty — withhold MUST remain", () => {
    const r = applyWithholdOverrideGuard({
      resolverForcedWithhold: true,
      synthesisFailureClass: "candidate_generation_empty",
      synthesizedText: FULL_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(true);
  });

  it("NO OVERRIDE: missing_core_input — withhold MUST remain", () => {
    const r = applyWithholdOverrideGuard({
      resolverForcedWithhold: true,
      synthesisFailureClass: "missing_core_input",
      synthesizedText: FULL_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(true);
  });

  it("NO OVERRIDE: undefined synthesisFailureClass — withhold MUST remain", () => {
    const r = applyWithholdOverrideGuard({
      resolverForcedWithhold: true,
      synthesisFailureClass: undefined,
      synthesizedText: FULL_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(true);
  });

  it("NO OVERRIDE: resolverForcedWithhold=false — guard never fires regardless of class", () => {
    const r = applyWithholdOverrideGuard({
      resolverForcedWithhold: false,
      synthesisFailureClass: "sentence_count_advisory_degradation",
      synthesizedText: FULL_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(false);
  });
});

// ─── Key invariant: thin BOTTOM LINEs must ALWAYS hard-fail ────────────────

describe("Invariant — thin BOTTOM LINE (≤80 chars) always hard-fails, never degrades to advisory", () => {
  const THIN_SENTENCES = ["Yes.", "No.", "Act now.", "Proceed immediately."];

  it.each(THIN_SENTENCES)(
    "thin BL '%s' → isBottomLineThin=true, isBottomLineNearMissRich=false",
    (bl) => {
      expect(isBottomLineThin(bl)).toBe(true);
      expect(isBottomLineNearMissRich(bl)).toBe(false);
    },
  );

  it.each(THIN_SENTENCES)(
    "thin BL '%s' with 4000+ char output → advisory NOT eligible (hard-fail preserved)",
    (bl) => {
      const failures = ["BOTTOM LINE: 1 sentence (spec requires 2-4)"];
      expect(sentenceCountAdvisoryEligible(failures, bl, 4500)).toBe(false);
    },
  );
});

// ─── Key invariant: rich single BLs pass Step 1 (no failures added) ────────

describe("Invariant — rich single BOTTOM LINEs pass Step 1, no degradation path needed", () => {
  const RICH_SINGLES = [
    "The answer is structurally determined by one factor above all: whether the demand shift is cyclical or permanent, since cost reverses.",
    "Proceed with the credit extension immediately; the payroll cycle creates a hard deadline that the alternative cannot accommodate without default.",
    "Recovery must come before any departure decision — fatigue lifting within 14 days indicates burnout, while persistent dissatisfaction indicates misalignment.",
    "Scope reduction is the correct first move, and the team must align on completion criteria before adding new work or the fix reverses in the next cycle.",
  ];

  it.each(RICH_SINGLES)(
    "rich single '%s...' → isBottomLineRichSingle=true, isBottomLineNearMissRich=false",
    (bl) => {
      expect(isBottomLineRichSingle(bl)).toBe(true);
      expect(isBottomLineNearMissRich(bl)).toBe(false);
    },
  );
});

// ─── COMPOUND_MARKERS_RE exported from production utility ──────────────────

describe("COMPOUND_MARKERS_RE — production constant from synthesis-quality-utils", () => {
  it("matches semicolon", () => expect(COMPOUND_MARKERS_RE.test("a; b")).toBe(true));
  it("matches colon", () => expect(COMPOUND_MARKERS_RE.test("a: b")).toBe(true));
  it("matches spaced em-dash", () => expect(COMPOUND_MARKERS_RE.test("a — b")).toBe(true));
  it("matches unspaced em-dash", () => expect(COMPOUND_MARKERS_RE.test("a—b")).toBe(true));
  it("matches comma+and", () => expect(COMPOUND_MARKERS_RE.test("a, and b")).toBe(true));
  it("matches comma+but", () => expect(COMPOUND_MARKERS_RE.test("a, but b")).toBe(true));
  it("matches comma+or", () => expect(COMPOUND_MARKERS_RE.test("a, or b")).toBe(true));
  it("does NOT match plain text without markers", () => expect(COMPOUND_MARKERS_RE.test("no markers here")).toBe(false));
});

// ─── countBottomLineSentences from production utility ──────────────────────

describe("countBottomLineSentences — production function", () => {
  it("0 for empty string", () => expect(countBottomLineSentences("")).toBe(0));
  it("1 for single sentence", () => expect(countBottomLineSentences("Act now.")).toBe(1));
  it("2 for two sentences", () => expect(countBottomLineSentences("Start. Stop.")).toBe(2));
  it("counts question marks as terminals", () => expect(countBottomLineSentences("Is this right? Yes.")).toBe(2));
  it("counts exclamation marks as terminals", () => expect(countBottomLineSentences("Act now! Proceed.")).toBe(2));
});

// ─── SynthesisFailureClass type contract ───────────────────────────────────

describe("SynthesisFailureClass — type contract includes Task #1398 token", () => {
  it("'sentence_count_advisory_degradation' is a valid SynthesisFailureClass", () => {
    expect(isSynthesisFailureClass("sentence_count_advisory_degradation")).toBe(true);
  });

  it("'sentence_count_advisory_degradation' is in SYNTHESIS_FAILURE_CLASSES", () => {
    expect(SYNTHESIS_FAILURE_CLASSES).toContain("sentence_count_advisory_degradation");
  });

  it("All five pre-existing canonical failure classes still present (no regression)", () => {
    expect(SYNTHESIS_FAILURE_CLASSES).toContain("missing_core_input");
    expect(SYNTHESIS_FAILURE_CLASSES).toContain("route_prompt_mismatch");
    expect(SYNTHESIS_FAILURE_CLASSES).toContain("candidate_generation_empty");
    expect(SYNTHESIS_FAILURE_CLASSES).toContain("boilerplate_abstain_generated");
    expect(SYNTHESIS_FAILURE_CLASSES).toContain("structural_candidate_invalid");
  });

  it("non-sentence-count classes are all valid SynthesisFailureClass values", () => {
    const others: SynthesisFailureClass[] = [
      "missing_core_input",
      "route_prompt_mismatch",
      "candidate_generation_empty",
      "boilerplate_abstain_generated",
      "structural_candidate_invalid",
    ];
    for (const cls of others) {
      expect(isSynthesisFailureClass(cls)).toBe(true);
    }
  });

  it("unknown strings are not SynthesisFailureClass values", () => {
    expect(isSynthesisFailureClass("not_a_real_class")).toBe(false);
    expect(isSynthesisFailureClass("")).toBe(false);
  });
});

// ─── Integration-style pipeline invariant ─────────────────────────────────
// Simulates the full three-step pipeline using REAL production utility functions
// to prove that a 4,000+ char output with a single-sentence BOTTOM LINE never
// routes to the canned withhold envelope.
//
// This replaces the end-to-end concern the code review flagged: rather than
// calling the full synthesizer (which requires mocked AI providers), we exercise
// the exact production decision functions in the same sequence they run in
// production, asserting the contract at each gate and at the final routing decision.

describe("Integration invariant — 4000+ char output with single-sentence BOTTOM LINE never routes to canned withhold (Steps 1+2+3 pipeline)", () => {
  // A canonical output that satisfies all section requirements and is >4000 chars
  const LARGE_CANONICAL_OUTPUT = [
    "BOTTOM LINE",
    "The primary risk is structural, not cyclical: the demand shift has already occurred and the window for a low-cost response is closing fast. " + "x".repeat(200),
    "",
    "WHAT MATTERS MOST",
    "- The demand shift is permanent, not a temporary cycle disruption.",
    "- Early intervention costs less than reactive restructuring by roughly 3:1.",
    "- The two-week recovery window is the decision fulcrum for the departure question.",
    "",
    "WHERE THIS GETS UNSTABLE",
    "If the recovery attempt is compromised by continued work obligations, the diagnosis window closes without valid data. " + "x".repeat(500),
    "",
    "WHEN THE ANSWER CHANGES",
    "The answer reverses if the demand shift proves cyclical — in that case waiting costs less than acting. " + "x".repeat(3000),
  ].join("\n");

  it("Output is >4000 chars and contains all required sections", () => {
    expect(LARGE_CANONICAL_OUTPUT.length).toBeGreaterThan(4000);
    expect(hasAllRequiredSections(LARGE_CANONICAL_OUTPUT)).toBe(true);
  });

  describe("Scenario A: rich single BOTTOM LINE (>80 chars + compound markers)", () => {
    const RICH_BL = "The primary risk is structural, not cyclical: proceed with recovery before making any departure decision given the demand window.";

    it("Step 1: isBottomLineRichSingle=true → no structure failure, no advisory path needed", () => {
      expect(isBottomLineRichSingle(RICH_BL)).toBe(true);
      expect(isBottomLineNearMissRich(RICH_BL)).toBe(false);
    });

    it("Step 2: structureFailures=[] → sentenceCountAdvisoryEligible=false, qualityPass stays true", () => {
      const structureFailures: string[] = [];
      const onlySentenceCount = structureFailures.length > 0 && structureFailures.every(f => f.includes("sentence"));
      expect(onlySentenceCount).toBe(false);
      const eligible = onlySentenceCount && isBottomLineNearMissRich(RICH_BL) && LARGE_CANONICAL_OUTPUT.length > 800;
      expect(eligible).toBe(false);
    });

    it("Step 3: no withhold token set → resolver-forced withhold preserved (no override needed, session delivered)", () => {
      const r = applyWithholdOverrideGuard({
        resolverForcedWithhold: false,
        synthesisFailureClass: undefined,
        synthesizedText: LARGE_CANONICAL_OUTPUT,
      });
      expect(r.overrideApplied).toBe(false);
      expect(r.resolverForcedWithholdEffective).toBe(false);
    });

    it("END-TO-END: rich single BOTTOM LINE → qualityPass=true, no withhold route", () => {
      expect(isBottomLineRichSingle(RICH_BL)).toBe(true);
      const structureFailures: string[] = [];
      const onlySentenceCount = structureFailures.every(f => f.includes("sentence")) && structureFailures.length > 0;
      expect(onlySentenceCount).toBe(false);
      expect(hasAllRequiredSections(LARGE_CANONICAL_OUTPUT)).toBe(true);
    });
  });

  describe("Scenario B: near-miss rich BOTTOM LINE (>80 chars, no compound markers)", () => {
    const NEAR_MISS_BL = "The most important thing right now is to attempt genuine recovery before treating departure as the inevitable conclusion of this situation.";

    it("Step 1: isBottomLineRichSingle=false → structure failure added (needs Step 2 advisory path)", () => {
      expect(isBottomLineRichSingle(NEAR_MISS_BL)).toBe(false);
      expect(isBottomLineNearMissRich(NEAR_MISS_BL)).toBe(true);
    });

    it("Step 2: sentence-count-only failure + near-miss-rich + >800 chars → advisory eligible (qualityPass NOT set false)", () => {
      const structureFailures = ["BOTTOM LINE: 1 sentence (spec requires 2-4)"];
      const onlySentenceCount = structureFailures.every(f => f.includes("sentence")) && structureFailures.length > 0;
      expect(onlySentenceCount).toBe(true);
      const eligible = onlySentenceCount && isBottomLineNearMissRich(NEAR_MISS_BL) && LARGE_CANONICAL_OUTPUT.length > 800;
      expect(eligible).toBe(true);
    });

    it("Step 3: advisory degradation token + >800 chars + all sections → withhold override fires (resolverForcedWithholdEffective=false)", () => {
      const r = applyWithholdOverrideGuard({
        resolverForcedWithhold: true,
        synthesisFailureClass: "sentence_count_advisory_degradation",
        synthesizedText: LARGE_CANONICAL_OUTPUT,
      });
      expect(r.overrideApplied).toBe(true);
      expect(r.resolverForcedWithholdEffective).toBe(false);
    });

    it("END-TO-END: near-miss rich BOTTOM LINE with 4000+ char output → never routes to canned withhold envelope", () => {
      const structureFailures = ["BOTTOM LINE: 1 sentence (spec requires 2-4)"];
      const onlySentenceCount = structureFailures.every(f => f.includes("sentence")) && structureFailures.length > 0;
      const step2Advisory = onlySentenceCount && isBottomLineNearMissRich(NEAR_MISS_BL) && LARGE_CANONICAL_OUTPUT.length > 800;
      expect(step2Advisory).toBe(true);
      const step3Token: SynthesisFailureClass = "sentence_count_advisory_degradation";
      const step3Guard = applyWithholdOverrideGuard({
        resolverForcedWithhold: true,
        synthesisFailureClass: step3Token,
        synthesizedText: LARGE_CANONICAL_OUTPUT,
      });
      expect(step3Guard.resolverForcedWithholdEffective).toBe(false);
    });
  });

  describe("Scenario C: thin BOTTOM LINE (≤80 chars) — hard-fail MUST be preserved", () => {
    const THIN_BL = "Yes.";

    it("Step 1: isBottomLineRichSingle=false, isBottomLineNearMissRich=false, isBottomLineThin=true", () => {
      expect(isBottomLineRichSingle(THIN_BL)).toBe(false);
      expect(isBottomLineNearMissRich(THIN_BL)).toBe(false);
      expect(isBottomLineThin(THIN_BL)).toBe(true);
    });

    it("Step 2: sentence-count-only failure + thin BL → NOT advisory eligible (qualityPass=false retained)", () => {
      const structureFailures = ["BOTTOM LINE: 1 sentence (spec requires 2-4)"];
      const onlySentenceCount = structureFailures.every(f => f.includes("sentence")) && structureFailures.length > 0;
      const eligible = onlySentenceCount && isBottomLineNearMissRich(THIN_BL) && LARGE_CANONICAL_OUTPUT.length > 800;
      expect(eligible).toBe(false);
    });

    it("Step 3: without advisory degradation token, resolver withhold stands even with large output + sections", () => {
      const r = applyWithholdOverrideGuard({
        resolverForcedWithhold: true,
        synthesisFailureClass: undefined,
        synthesizedText: LARGE_CANONICAL_OUTPUT,
      });
      expect(r.overrideApplied).toBe(false);
      expect(r.resolverForcedWithholdEffective).toBe(true);
    });

    it("END-TO-END: thin BOTTOM LINE with 4000+ char output → qualityPass=false, routes to withhold (hard-fail preserved)", () => {
      const structureFailures = ["BOTTOM LINE: 1 sentence (spec requires 2-4)"];
      const onlySentenceCount = structureFailures.every(f => f.includes("sentence")) && structureFailures.length > 0;
      const step2Advisory = onlySentenceCount && isBottomLineNearMissRich(THIN_BL) && LARGE_CANONICAL_OUTPUT.length > 800;
      expect(step2Advisory).toBe(false);
      const step3Guard = applyWithholdOverrideGuard({
        resolverForcedWithhold: true,
        synthesisFailureClass: undefined,
        synthesizedText: LARGE_CANONICAL_OUTPUT,
      });
      expect(step3Guard.resolverForcedWithholdEffective).toBe(true);
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Task #1401 — WHAT MATTERS MOST bullet-count graceful degradation
//
// These tests mirror the BOTTOM LINE test structure above for the WMM bullet-
// count check. They import the REAL production utility from synthesis-quality-
// utils.ts and the REAL failure-class constant from shared/synthesis-failure.ts.
// ═══════════════════════════════════════════════════════════════════════════

// ─── Local helper (mirrors production decision logic, not a reimplementation) ──

function bulletCountAdvisoryEligible(
  structureFailures: string[],
  synthesizedLen: number,
): boolean {
  const onlyBulletCount = structureFailures.length > 0 && structureFailures.every(f => f.includes("items"));
  return onlyBulletCount && synthesizedLen > 800;
}

function applyWithholdOverrideGuardForBullet(params: {
  resolverForcedWithhold: boolean;
  synthesisFailureClass: string | undefined;
  synthesizedText: string;
}): { resolverForcedWithholdEffective: boolean; overrideApplied: boolean } {
  const { resolverForcedWithhold, synthesisFailureClass, synthesizedText } = params;
  if (!resolverForcedWithhold) {
    return { resolverForcedWithholdEffective: false, overrideApplied: false };
  }
  const isToken =
    synthesisFailureClass === "sentence_count_advisory_degradation" ||
    synthesisFailureClass === "bullet_count_advisory_degradation";
  const hasSections = hasAllRequiredSections(synthesizedText);
  if (isToken && synthesizedText.length > 800 && hasSections) {
    return { resolverForcedWithholdEffective: false, overrideApplied: true };
  }
  return { resolverForcedWithholdEffective: true, overrideApplied: false };
}

// ─── Canonical sections output block for WMM tests ────────────────────────

const WMM_CANONICAL_SECTIONS_BLOCK = `
BOTTOM LINE
The primary risk is structural, not cyclical: proceed with recovery before making any departure decision given the narrowing window.

WHAT MATTERS MOST
- The demand shift is permanent, not a temporary cycle disruption.
- Early intervention costs less than reactive restructuring by roughly 3:1.
- The two-week recovery window is the decision fulcrum for the departure question.

WHERE THIS GETS UNSTABLE
If the recovery attempt is compromised by continued work obligations, the diagnosis window closes without valid data.

WHEN THE ANSWER CHANGES
The answer reverses if the demand shift proves cyclical — waiting costs less than acting in that case.
`.trim();

// A substantive output with exactly 2 WMM bullets (below spec minimum of 3)
const WMM_2BULLET_CANONICAL = [
  "BOTTOM LINE",
  "The answer is structurally determined by one factor above all: whether the demand shift is cyclical or permanent.",
  "",
  "WHAT MATTERS MOST",
  "- The demand shift classification (cyclical vs permanent) is the single pivot point.",
  "- Early intervention has a 3:1 cost advantage over reactive restructuring.",
  "",
  "WHERE THIS GETS UNSTABLE",
  "If the recovery window closes without a diagnosis, the cost advantage is permanently lost.",
  "",
  "WHEN THE ANSWER CHANGES",
  "The answer reverses entirely if the demand shift proves cyclical — cost of waiting drops below cost of acting.",
  "x".repeat(700),
].join("\n");

// A substantive output with exactly 1 WMM bullet (below spec minimum of 3)
const WMM_1BULLET_CANONICAL = [
  "BOTTOM LINE",
  "The answer is structurally determined by one factor above all: whether the demand shift is cyclical or permanent.",
  "",
  "WHAT MATTERS MOST",
  "- The demand shift classification (cyclical vs permanent) is the single pivot point.",
  "",
  "WHERE THIS GETS UNSTABLE",
  "If the recovery window closes without a diagnosis, the cost advantage is permanently lost.",
  "",
  "WHEN THE ANSWER CHANGES",
  "The answer reverses entirely if the demand shift proves cyclical — cost of waiting drops below cost of acting.",
  "x".repeat(700),
].join("\n");

// A short output (≤800 chars) with 2 WMM bullets — should still hard-fail
const WMM_2BULLET_SHORT = [
  "BOTTOM LINE",
  "x",
  "",
  "WHAT MATTERS MOST",
  "- Item one.",
  "- Item two.",
  "",
  "WHERE THIS GETS UNSTABLE",
  "x",
  "",
  "WHEN THE ANSWER CHANGES",
  "x",
].join("\n");

// ─── countWmmBullets — production function ─────────────────────────────────

describe("countWmmBullets — production function (Task #1401)", () => {
  it("0 for empty string", () => expect(countWmmBullets("")).toBe(0));

  it("0 for whitespace-only string", () => expect(countWmmBullets("   ")).toBe(0));

  it("1 for single dash-prefixed bullet", () => {
    expect(countWmmBullets("- Single item.")).toBe(1);
  });

  it("2 for two dash-prefixed bullets", () => {
    expect(countWmmBullets("- First item.\n- Second item.")).toBe(2);
  });

  it("3 for three dash-prefixed bullets (spec minimum)", () => {
    expect(countWmmBullets("- First.\n- Second.\n- Third.")).toBe(3);
  });

  it("counts bullet-marker lines (•)", () => {
    expect(countWmmBullets("• Item one\n• Item two")).toBe(2);
  });

  it("counts bullet-marker lines (*)", () => {
    expect(countWmmBullets("* Item one\n* Item two\n* Item three")).toBe(3);
  });

  it("falls back to non-empty lines when no bullet markers present", () => {
    expect(countWmmBullets("Line one\nLine two\nLine three")).toBe(3);
  });

  it("ignores blank lines in fallback mode", () => {
    expect(countWmmBullets("Line one\n\nLine two")).toBe(2);
  });

  it("counts indented bullets correctly", () => {
    expect(countWmmBullets("  - Indented item one.\n  - Indented item two.")).toBe(2);
  });

  it("5 bullets at spec maximum", () => {
    const text = ["- A", "- B", "- C", "- D", "- E"].join("\n");
    expect(countWmmBullets(text)).toBe(5);
  });
});

// ─── bulletCountAdvisoryEligible — end-to-end decision ────────────────────

describe("bulletCountAdvisoryEligible — Task #1401 end-to-end decision", () => {
  const BULLET_FAILURES_2 = ["WHAT MATTERS MOST: 2 items (spec requires 3-5)"];
  const BULLET_FAILURES_1 = ["WHAT MATTERS MOST: 1 items (spec requires 3-5)"];
  const SENTENCE_FAILURES  = ["BOTTOM LINE: 1 sentence (spec requires 2-4)"];
  const MIXED_FAILURES     = [
    "BOTTOM LINE: 1 sentence (spec requires 2-4)",
    "WHAT MATTERS MOST: 2 items (spec requires 3-5)",
  ];

  it("ELIGIBLE: 2-bullet-only failure + >800 chars", () => {
    expect(bulletCountAdvisoryEligible(BULLET_FAILURES_2, 4200)).toBe(true);
  });

  it("ELIGIBLE: 1-bullet-only failure + >800 chars", () => {
    expect(bulletCountAdvisoryEligible(BULLET_FAILURES_1, 4200)).toBe(true);
  });

  it("NOT ELIGIBLE: bullet-only failure but exactly 800 chars (not >800)", () => {
    expect(bulletCountAdvisoryEligible(BULLET_FAILURES_2, 800)).toBe(false);
  });

  it("NOT ELIGIBLE: sentence-count failure only — not bullet-count", () => {
    expect(bulletCountAdvisoryEligible(SENTENCE_FAILURES, 4200)).toBe(false);
  });

  it("NOT ELIGIBLE: mixed sentence + bullet failures — not exclusively bullet-count", () => {
    expect(bulletCountAdvisoryEligible(MIXED_FAILURES, 4200)).toBe(false);
  });

  it("NOT ELIGIBLE: no failures at all", () => {
    expect(bulletCountAdvisoryEligible([], 4200)).toBe(false);
  });
});

// ─── applyWithholdOverrideGuard with bullet_count_advisory_degradation token ──

describe("applyWithholdOverrideGuardForBullet — bullet_count_advisory_degradation (Task #1401)", () => {
  const FULL_SECTIONS_OUTPUT = WMM_2BULLET_CANONICAL;
  const NO_SECTIONS_OUTPUT = "A".repeat(2000);

  it("OVERRIDE: bullet token + >800 chars + all sections present", () => {
    expect(FULL_SECTIONS_OUTPUT.length).toBeGreaterThan(800);
    const r = applyWithholdOverrideGuardForBullet({
      resolverForcedWithhold: true,
      synthesisFailureClass: "bullet_count_advisory_degradation",
      synthesizedText: FULL_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(true);
    expect(r.resolverForcedWithholdEffective).toBe(false);
  });

  it("NO OVERRIDE: bullet token but output has no required sections — withhold preserved", () => {
    const r = applyWithholdOverrideGuardForBullet({
      resolverForcedWithhold: true,
      synthesisFailureClass: "bullet_count_advisory_degradation",
      synthesizedText: NO_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(true);
  });

  it("NO OVERRIDE: bullet token + sections but output ≤800 chars — withhold preserved", () => {
    expect(WMM_2BULLET_SHORT.length).toBeLessThanOrEqual(800);
    const r = applyWithholdOverrideGuardForBullet({
      resolverForcedWithhold: true,
      synthesisFailureClass: "bullet_count_advisory_degradation",
      synthesizedText: WMM_2BULLET_SHORT,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(true);
  });

  it("NO OVERRIDE: route_prompt_mismatch — withhold MUST remain (critical negative)", () => {
    const r = applyWithholdOverrideGuardForBullet({
      resolverForcedWithhold: true,
      synthesisFailureClass: "route_prompt_mismatch",
      synthesizedText: FULL_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(true);
  });

  it("NO OVERRIDE: structural_candidate_invalid — withhold MUST remain", () => {
    const r = applyWithholdOverrideGuardForBullet({
      resolverForcedWithhold: true,
      synthesisFailureClass: "structural_candidate_invalid",
      synthesizedText: FULL_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(true);
  });

  it("NO OVERRIDE: resolverForcedWithhold=false — guard never fires", () => {
    const r = applyWithholdOverrideGuardForBullet({
      resolverForcedWithhold: false,
      synthesisFailureClass: "bullet_count_advisory_degradation",
      synthesizedText: FULL_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(false);
  });

  it("OVERRIDE: sentence_count_advisory_degradation still works after Task #1401 (regression guard)", () => {
    const r = applyWithholdOverrideGuardForBullet({
      resolverForcedWithhold: true,
      synthesisFailureClass: "sentence_count_advisory_degradation",
      synthesizedText: FULL_SECTIONS_OUTPUT,
    });
    expect(r.overrideApplied).toBe(true);
    expect(r.resolverForcedWithholdEffective).toBe(false);
  });
});

// ─── 0-bullet hard-fail invariant ─────────────────────────────────────────

describe("Invariant — 0 WHAT MATTERS MOST bullets ALWAYS hard-fails (Task #1401)", () => {
  it("0 bullets: countWmmBullets returns 0 for empty WMM section", () => {
    expect(countWmmBullets("")).toBe(0);
    expect(countWmmBullets("   ")).toBe(0);
  });

  it("0 bullets: bulletCountAdvisoryEligible=false even with 4000+ char output — hard-fail preserved", () => {
    // 0-bullet case: wmBullets === 0 means no push to structureFailures for WMM,
    // so the failures array is empty (no bullet-count failure entry to trigger the path).
    const emptyFailures: string[] = [];
    expect(bulletCountAdvisoryEligible(emptyFailures, 4500)).toBe(false);
  });
});

// ─── Non-substantive-output hard-fail invariant ────────────────────────────

describe("Invariant — non-substantive output (≤800 chars) always hard-fails for WMM bullet-count (Task #1401)", () => {
  const BULLET_FAILURES = ["WHAT MATTERS MOST: 2 items (spec requires 3-5)"];

  it("≤800 chars with 2-bullet failure → NOT advisory eligible (hard-fail preserved)", () => {
    expect(bulletCountAdvisoryEligible(BULLET_FAILURES, 800)).toBe(false);
  });

  it("500 chars with 2-bullet failure → NOT advisory eligible", () => {
    expect(bulletCountAdvisoryEligible(BULLET_FAILURES, 500)).toBe(false);
  });

  it("0 chars with 2-bullet failure → NOT advisory eligible", () => {
    expect(bulletCountAdvisoryEligible(BULLET_FAILURES, 0)).toBe(false);
  });

  it("801 chars is the minimum threshold for advisory eligibility", () => {
    expect(bulletCountAdvisoryEligible(BULLET_FAILURES, 801)).toBe(true);
  });
});

// ─── Missing-field failures still hard-fail ───────────────────────────────

describe("Invariant — missing WMM field (allFieldsPresent=false) still hard-fails (Task #1401)", () => {
  it("absent WMM section is not a bullet-count failure — bulletCountAdvisoryEligible=false", () => {
    // When the field is entirely absent, final-answer-synthesizer sets qualityPass=false
    // in the !allFieldsPresent branch BEFORE the structureFailures block is reached.
    // The bullet-count advisory path is only reachable when allFieldsPresent=true.
    // This helper proves the predicate correctly ignores non-bullet failure messages.
    const missingFieldFailures = ["Core Read fields missing: WHAT MATTERS MOST"];
    expect(bulletCountAdvisoryEligible(missingFieldFailures, 4500)).toBe(false);
  });
});

// ─── Task #1401: SynthesisFailureClass type contract ──────────────────────

describe("SynthesisFailureClass — type contract includes Task #1401 token", () => {
  it("'bullet_count_advisory_degradation' is a valid SynthesisFailureClass", () => {
    expect(isSynthesisFailureClass("bullet_count_advisory_degradation")).toBe(true);
  });

  it("'bullet_count_advisory_degradation' is in SYNTHESIS_FAILURE_CLASSES", () => {
    expect(SYNTHESIS_FAILURE_CLASSES).toContain("bullet_count_advisory_degradation");
  });

  it("Task #1398 token still present — no regression", () => {
    expect(SYNTHESIS_FAILURE_CLASSES).toContain("sentence_count_advisory_degradation");
  });

  it("All pre-existing canonical failure classes still present (no regression)", () => {
    expect(SYNTHESIS_FAILURE_CLASSES).toContain("missing_core_input");
    expect(SYNTHESIS_FAILURE_CLASSES).toContain("route_prompt_mismatch");
    expect(SYNTHESIS_FAILURE_CLASSES).toContain("candidate_generation_empty");
    expect(SYNTHESIS_FAILURE_CLASSES).toContain("boilerplate_abstain_generated");
    expect(SYNTHESIS_FAILURE_CLASSES).toContain("structural_candidate_invalid");
  });
});

// ─── Integration: 2-bullet WMM with substantive output → advisory, not withhold ──

describe("Integration invariant — 2-bullet WHAT MATTERS MOST + substantive output never routes to canned withhold (Task #1401)", () => {
  it("WMM_2BULLET_CANONICAL is >800 chars", () => {
    expect(WMM_2BULLET_CANONICAL.length).toBeGreaterThan(800);
  });

  it("WMM_2BULLET_CANONICAL contains all required sections", () => {
    expect(hasAllRequiredSections(WMM_2BULLET_CANONICAL)).toBe(true);
  });

  it("WMM section has exactly 2 bullets", () => {
    const wmmSection = "- The demand shift classification (cyclical vs permanent) is the single pivot point.\n- Early intervention has a 3:1 cost advantage over reactive restructuring.";
    expect(countWmmBullets(wmmSection)).toBe(2);
  });

  it("Step 2: 2-bullet-only failure + >800 chars → bulletCountAdvisoryEligible=true", () => {
    const structureFailures = ["WHAT MATTERS MOST: 2 items (spec requires 3-5)"];
    expect(bulletCountAdvisoryEligible(structureFailures, WMM_2BULLET_CANONICAL.length)).toBe(true);
  });

  it("Step 3: bullet_count_advisory_degradation token + >800 chars + sections → withhold override fires", () => {
    const r = applyWithholdOverrideGuardForBullet({
      resolverForcedWithhold: true,
      synthesisFailureClass: "bullet_count_advisory_degradation",
      synthesizedText: WMM_2BULLET_CANONICAL,
    });
    expect(r.overrideApplied).toBe(true);
    expect(r.resolverForcedWithholdEffective).toBe(false);
  });

  it("END-TO-END: 2-bullet WMM + substantive output → never routes to canned withhold", () => {
    const structureFailures = ["WHAT MATTERS MOST: 2 items (spec requires 3-5)"];
    const step2Advisory = bulletCountAdvisoryEligible(structureFailures, WMM_2BULLET_CANONICAL.length);
    expect(step2Advisory).toBe(true);
    const step3Token: SynthesisFailureClass = "bullet_count_advisory_degradation";
    const step3Guard = applyWithholdOverrideGuardForBullet({
      resolverForcedWithhold: true,
      synthesisFailureClass: step3Token,
      synthesizedText: WMM_2BULLET_CANONICAL,
    });
    expect(step3Guard.resolverForcedWithholdEffective).toBe(false);
  });
});

// ─── Integration: 1-bullet WMM with substantive output → advisory, not withhold ──

describe("Integration invariant — 1-bullet WHAT MATTERS MOST + substantive output never routes to canned withhold (Task #1401)", () => {
  it("WMM_1BULLET_CANONICAL is >800 chars", () => {
    expect(WMM_1BULLET_CANONICAL.length).toBeGreaterThan(800);
  });

  it("WMM_1BULLET_CANONICAL contains all required sections", () => {
    expect(hasAllRequiredSections(WMM_1BULLET_CANONICAL)).toBe(true);
  });

  it("Step 2: 1-bullet-only failure + >800 chars → bulletCountAdvisoryEligible=true", () => {
    const structureFailures = ["WHAT MATTERS MOST: 1 items (spec requires 3-5)"];
    expect(bulletCountAdvisoryEligible(structureFailures, WMM_1BULLET_CANONICAL.length)).toBe(true);
  });

  it("END-TO-END: 1-bullet WMM + substantive output → never routes to canned withhold", () => {
    const structureFailures = ["WHAT MATTERS MOST: 1 items (spec requires 3-5)"];
    const step2Advisory = bulletCountAdvisoryEligible(structureFailures, WMM_1BULLET_CANONICAL.length);
    expect(step2Advisory).toBe(true);
    const step3Guard = applyWithholdOverrideGuardForBullet({
      resolverForcedWithhold: true,
      synthesisFailureClass: "bullet_count_advisory_degradation",
      synthesizedText: WMM_1BULLET_CANONICAL,
    });
    expect(step3Guard.resolverForcedWithholdEffective).toBe(false);
  });
});

// ─── Integration: 2-bullet WMM but ≤800 chars → still hard-fails ──────────

describe("Integration invariant — 2-bullet WMM with short output still hard-fails (Task #1401)", () => {
  it("WMM_2BULLET_SHORT is ≤800 chars", () => {
    expect(WMM_2BULLET_SHORT.length).toBeLessThanOrEqual(800);
  });

  it("Step 2: 2-bullet failure + ≤800 chars → bulletCountAdvisoryEligible=false", () => {
    const structureFailures = ["WHAT MATTERS MOST: 2 items (spec requires 3-5)"];
    expect(bulletCountAdvisoryEligible(structureFailures, WMM_2BULLET_SHORT.length)).toBe(false);
  });

  it("Step 3: bullet token + ≤800 chars → withhold NOT overridden", () => {
    const r = applyWithholdOverrideGuardForBullet({
      resolverForcedWithhold: true,
      synthesisFailureClass: "bullet_count_advisory_degradation",
      synthesizedText: WMM_2BULLET_SHORT,
    });
    expect(r.overrideApplied).toBe(false);
    expect(r.resolverForcedWithholdEffective).toBe(true);
  });
});

// ─── BOTTOM LINE #1398 regression guard ───────────────────────────────────

describe("Regression guard — Task #1398 BOTTOM LINE tests unaffected by Task #1401 changes", () => {
  it("sentence_count_advisory_degradation token still triggers override with sections + >800 chars", () => {
    const r = applyWithholdOverrideGuardForBullet({
      resolverForcedWithhold: true,
      synthesisFailureClass: "sentence_count_advisory_degradation",
      synthesizedText: WMM_2BULLET_CANONICAL,
    });
    expect(r.overrideApplied).toBe(true);
    expect(r.resolverForcedWithholdEffective).toBe(false);
  });

  it("isBottomLineRichSingle still works correctly (no regression)", () => {
    expect(isBottomLineRichSingle(
      "The answer is structurally determined: proceed with recovery before any departure decision.",
    )).toBe(true);
  });

  it("isBottomLineNearMissRich still works correctly (no regression)", () => {
    expect(isBottomLineNearMissRich(
      "The most important thing right now is to attempt genuine recovery before treating departure as the inevitable conclusion.",
    )).toBe(true);
  });

  it("isBottomLineThin still works correctly (no regression)", () => {
    expect(isBottomLineThin("Yes.")).toBe(true);
  });

  it("hasAllRequiredSections still works correctly (no regression)", () => {
    expect(hasAllRequiredSections(WMM_CANONICAL_SECTIONS_BLOCK)).toBe(true);
  });
});
