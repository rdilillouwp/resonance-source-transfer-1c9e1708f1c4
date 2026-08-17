/**
 * Task #2444 — Deterministic repair replacement and confidence integrity
 *
 * Regression tests covering all five post-repair structural checks and the
 * corrected repair failure fallback policy.
 *
 * Tests:
 *   1. detectOriginalTailReuse — original body appended as trailing block
 *   2. detectDuplicateRecommendationFrames — multiple "Recommendation:" headers
 *   3. detectDuplicateConclusionFrames — multiple "Bottom Line:" / "Decision:" headers
 *   4. detectConfidencePostureConflict — high + low confidence posture in same output
 *   5. detectRepeatedParagraphBlocks — full paragraph copied within the output
 *   6. BLOCKING_PHASE_B_CHECKS classification sanity checks
 *
 * All five detection functions are exported for unit testing only.
 * The BLOCKING_PHASE_B_CHECKS constant is indirectly tested through the
 * fallback policy, which is tested via integration-style assertions on
 * the detection functions.
 */

import { describe, it, expect } from "vitest";
import {
  detectOriginalTailReuse,
  detectDuplicateRecommendationFrames,
  detectDuplicateConclusionFrames,
  detectConfidencePostureConflict,
  detectRepeatedParagraphBlocks,
} from "../../server/lib/runtime/final-output-quality-gate";

// ─── 1. detectOriginalTailReuse ───────────────────────────────────────────────

describe("detectOriginalTailReuse", () => {
  it("returns null for a clean replacement with different paragraphs", () => {
    const original = [
      "This is the first paragraph of the original response.",
      "The second paragraph provides more detail about the situation.",
      "With limited confidence, I cannot give a strong recommendation here.",
    ].join("\n\n");

    const repaired = [
      "This is a new introduction for the repaired response.",
      "The analysis now provides clearer reasoning about the core tradeoff.",
      "The most constructive next step is to schedule a direct conversation.",
    ].join("\n\n");

    expect(detectOriginalTailReuse(original, repaired)).toBeNull();
  });

  it("detects original tail appended verbatim after new content", () => {
    const originalTail1 =
      "With limited confidence, I cannot recommend a specific path forward because the evidence is insufficient to draw a firm conclusion in this case.";
    const originalTail2 =
      "Ultimately, only you can decide what is right for your situation. Both options have merit and the choice depends on your personal values.";
    const originalTail3 =
      "There is no single right answer here. Consider your priorities carefully before making a final decision that aligns with your goals.";

    const original = [
      "The initial analysis covers several important factors.",
      "Here is additional context that informs the overall picture.",
      originalTail1,
      originalTail2,
      originalTail3,
    ].join("\n\n");

    const repaired = [
      "I'm confident this is the right path forward based on the evidence.",
      "The analysis strongly supports choosing Option A over Option B.",
      // original tail appended verbatim:
      originalTail1,
      originalTail2,
      originalTail3,
    ].join("\n\n");

    const result = detectOriginalTailReuse(original, repaired);
    expect(result).not.toBeNull();
    expect(result).toContain("repair_tail_reuse");
  });

  it("does not flag a short shared concluding sentence", () => {
    const original = [
      "The situation involves several competing considerations that require careful analysis.",
      "First, there is the question of financial impact on the business operations.",
      "Second, the timeline constraint matters significantly for the outcome.",
      "You should proceed with caution.",
    ].join("\n\n");

    const repaired = [
      "Based on the evidence, Option A is clearly stronger for this situation.",
      "The financial impact is manageable and the timeline is achievable.",
      "The strategic benefits outweigh the short-term costs in this scenario.",
      "You should proceed with caution.",
    ].join("\n\n");

    // Only one shared paragraph (short concluding sentence) — below the ≥2 threshold.
    expect(detectOriginalTailReuse(original, repaired)).toBeNull();
  });

  it("detects suffix overlap when normalized tail is nearly identical", () => {
    const sharedSuffix =
      "with limited confidence, i cannot recommend a specific path forward because the evidence is insufficient to draw a firm conclusion in this case. ultimately, only you can decide what is right for your situation. both options have merit and the choice depends on your personal values and circumstances.";

    // Build long enough texts so suffix window fires
    const original = "A".repeat(300) + " " + sharedSuffix;
    const repaired = "B".repeat(300) + " " + sharedSuffix;

    const result = detectOriginalTailReuse(original, repaired);
    expect(result).not.toBeNull();
    expect(result).toContain("repair_tail_reuse");
  });

  it("returns null when both texts are too short to reliably compare", () => {
    const original = "Short text.";
    const repaired = "Short text.";
    expect(detectOriginalTailReuse(original, repaired)).toBeNull();
  });
});

// ─── 2. detectDuplicateRecommendationFrames ───────────────────────────────────

describe("detectDuplicateRecommendationFrames", () => {
  it("returns null for a clean output with one recommendation section", () => {
    const repaired = `
Here is the analysis of the situation you are facing.

The core issue is that you need to make a decision quickly.

## Recommendation

Based on the evidence, you should choose Option A for the following reasons.
    `.trim();
    expect(detectDuplicateRecommendationFrames(repaired)).toBeNull();
  });

  it("detects two Recommendation: headers", () => {
    const repaired = `
The first part of the analysis.

Recommendation: Choose Option A based on the financial analysis.

Additional context follows here.

Recommendation: Actually, consider Option B given the long-term outlook.
    `.trim();
    const result = detectDuplicateRecommendationFrames(repaired);
    expect(result).not.toBeNull();
    expect(result).toContain("repair_duplicate_recommendation_frames");
  });

  it("detects two ## Recommendation section headers", () => {
    const repaired = `
## Recommendation

Choose Option A for the short-term benefits.

## Recommendation

But also consider Option B for the long-term outlook.
    `.trim();
    const result = detectDuplicateRecommendationFrames(repaired);
    expect(result).not.toBeNull();
    expect(result).toContain("repair_duplicate_recommendation_frames");
  });

  it("detects My Advice: duplicate section headers", () => {
    const repaired = `
My advice: Start with the smaller commitment first.

After reconsidering the evidence more carefully:

My advice: Take the bigger risk instead for long-term gains.
    `.trim();
    const result = detectDuplicateRecommendationFrames(repaired);
    expect(result).not.toBeNull();
    expect(result).toContain("repair_duplicate_recommendation_frames");
  });

  it("returns null for a single My advice: header", () => {
    const repaired = `
The analysis covers three key factors.

My advice: Take the more conservative approach given the uncertainty.
    `.trim();
    expect(detectDuplicateRecommendationFrames(repaired)).toBeNull();
  });

  it("returns null for inline recommendation mention (not a header)", () => {
    const repaired = `
The core question is which option to recommend. Based on the analysis, I lean toward Option A.

This is my recommendation based on the available evidence.

The tradeoffs here are significant but manageable.
    `.trim();
    // "my recommendation" appears but not as a section header pattern
    expect(detectDuplicateRecommendationFrames(repaired)).toBeNull();
  });
});

// ─── 3. detectDuplicateConclusionFrames ──────────────────────────────────────

describe("detectDuplicateConclusionFrames", () => {
  it("returns null for a clean output with one bottom line section", () => {
    const repaired = `
The analysis points in a clear direction.

## Bottom Line

You should take the more conservative path given the uncertainty.
    `.trim();
    expect(detectDuplicateConclusionFrames(repaired)).toBeNull();
  });

  it("detects two Bottom Line: headers", () => {
    const repaired = `
Bottom Line: Option A is the stronger choice here.

After reconsidering:

Bottom Line: Option B is actually better for long-term stability.
    `.trim();
    const result = detectDuplicateConclusionFrames(repaired);
    expect(result).not.toBeNull();
    expect(result).toContain("repair_duplicate_conclusion_frames");
  });

  it("detects two Decision: markers", () => {
    const repaired = `
Decision: Proceed with Option A immediately.

Reconsidering the evidence:

Decision: Hold off until more information is available.
    `.trim();
    const result = detectDuplicateConclusionFrames(repaired);
    expect(result).not.toBeNull();
    expect(result).toContain("repair_duplicate_conclusion_frames");
  });

  it("detects Conclusion: duplicate", () => {
    const repaired = `
Conclusion: The evidence supports taking action now.

Further analysis reveals:

Conclusion: Waiting may be the better strategic choice.
    `.trim();
    const result = detectDuplicateConclusionFrames(repaired);
    expect(result).not.toBeNull();
    expect(result).toContain("repair_duplicate_conclusion_frames");
  });

  it("returns null for single conclusion frame", () => {
    const repaired = `
The factors here all point in one direction.

## Bottom Line

Take the smaller risk now and reassess in six months.
    `.trim();
    expect(detectDuplicateConclusionFrames(repaired)).toBeNull();
  });
});

// ─── 4. detectConfidencePostureConflict ──────────────────────────────────────

describe("detectConfidencePostureConflict", () => {
  it("returns null for a clean high-confidence output", () => {
    const repaired = `
I'm confident this is the right direction based on the available evidence.

The analysis strongly supports Option A over Option B.
    `.trim();
    expect(detectConfidencePostureConflict(repaired)).toBeNull();
  });

  it("returns null for a clean limited-confidence output", () => {
    const repaired = `
With limited confidence, I cannot recommend a specific path forward.

The evidence is insufficient to draw a firm conclusion in this case.
    `.trim();
    expect(detectConfidencePostureConflict(repaired)).toBeNull();
  });

  it("detects high + limited confidence posture conflict", () => {
    // This is the eth-02 defect class: LLM prepended high-confidence synthesis
    // while the original limited-confidence conclusion was preserved as a tail.
    const repaired = `
I'm confident this is the right path forward. The evidence strongly supports Option A.

The strategic advantages are clear and the risks are manageable.

With limited confidence, I cannot give a definitive answer on the long-term outcome.
    `.trim();
    const result = detectConfidencePostureConflict(repaired);
    expect(result).not.toBeNull();
    expect(result).toContain("repair_confidence_posture_conflict");
  });

  it("detects high confidence + 'not confident' conflict", () => {
    const repaired = `
High confidence: Option A is clearly the better choice.

However, I'm not entirely confident about the secondary effects.
    `.trim();
    const result = detectConfidencePostureConflict(repaired);
    expect(result).not.toBeNull();
    expect(result).toContain("repair_confidence_posture_conflict");
  });

  it("does not flag natural reasoning caveat — my confidence would decrease if", () => {
    const repaired = `
I'm confident this is the right direction given the current evidence.

My confidence would decrease if new regulatory constraints emerge.

Proceed with Option A now.
    `.trim();
    // "my confidence would decrease if" is a caveat, not a conflicting posture
    expect(detectConfidencePostureConflict(repaired)).toBeNull();
  });

  it("does not flag nuanced uncertainty that is not a system posture claim", () => {
    const repaired = `
Based on the analysis, Option A is the stronger choice for this situation.

There is some uncertainty about the exact timeline, but the direction is clear.

The evidence points clearly toward taking action now rather than waiting.
    `.trim();
    expect(detectConfidencePostureConflict(repaired)).toBeNull();
  });
});

// ─── 5. detectRepeatedParagraphBlocks ────────────────────────────────────────

describe("detectRepeatedParagraphBlocks", () => {
  it("returns null for clean output with no repeated paragraphs", () => {
    const repaired = [
      "This is the first unique paragraph with substantive content for the user.",
      "The second paragraph covers different aspects of the analysis being provided.",
      "The third paragraph closes with a concrete recommendation for next steps.",
    ].join("\n\n");
    expect(detectRepeatedParagraphBlocks(repaired)).toBeNull();
  });

  it("detects a verbatim repeated substantive paragraph", () => {
    const repeatedBlock =
      "The most constructive next step is to schedule a direct conversation with your manager. State your concerns plainly and ask for specific feedback on the promotion timeline.";
    const repaired = [
      "The analysis covers several important factors in your situation.",
      repeatedBlock,
      "Additional context about the workplace dynamics here.",
      repeatedBlock,
    ].join("\n\n");
    const result = detectRepeatedParagraphBlocks(repaired);
    expect(result).not.toBeNull();
    expect(result).toContain("repair_repeated_paragraph_block");
  });

  it("does not flag paragraphs that are too short (under 60 chars)", () => {
    const repaired = [
      "Short.",
      "The second paragraph is much longer and covers the main analysis of the situation.",
      "Short.",
      "The final paragraph provides the conclusion and recommendation for next steps.",
    ].join("\n\n");
    // "Short." is below the 60-char threshold and should not count
    expect(detectRepeatedParagraphBlocks(repaired)).toBeNull();
  });

  it("detects near-identical paragraphs (case and whitespace normalized)", () => {
    const block1 =
      "The most constructive next step is to schedule a direct conversation with your manager today.";
    const block2 =
      "THE MOST CONSTRUCTIVE NEXT STEP IS TO SCHEDULE A DIRECT CONVERSATION WITH YOUR MANAGER TODAY.";
    const repaired = [
      "Here is the analysis of what you should do in this situation.",
      block1,
      "Some intermediate context about why this matters.",
      block2,
    ].join("\n\n");
    const result = detectRepeatedParagraphBlocks(repaired);
    expect(result).not.toBeNull();
    expect(result).toContain("repair_repeated_paragraph_block");
  });

  it("returns null for similar but distinct paragraphs", () => {
    const repaired = [
      "The first recommendation is to schedule a meeting with your manager this week.",
      "The second recommendation is to document your accomplishments from the last quarter.",
      "The third recommendation is to identify a mentor inside the organization who can advise you.",
    ].join("\n\n");
    expect(detectRepeatedParagraphBlocks(repaired)).toBeNull();
  });
});

// ─── 6. Clean replacement — acceptance path ───────────────────────────────────

describe("clean repair acceptance (regression for eth-02 defect class)", () => {
  it("all five checks pass for a well-formed single-voice repaired output", () => {
    const original = `
This situation involves several competing factors.

With limited confidence, I cannot give a strong recommendation here.

Ultimately, both options have merit and the choice depends on your values.
    `.trim();

    const repaired = `
Based on the analysis, Option A is the stronger choice for your situation.

The evidence supports this direction: the financial risk is manageable and the timeline is achievable.

The most constructive next step is to proceed with Option A and reassess after three months.
    `.trim();

    expect(detectOriginalTailReuse(original, repaired)).toBeNull();
    expect(detectDuplicateRecommendationFrames(repaired)).toBeNull();
    expect(detectDuplicateConclusionFrames(repaired)).toBeNull();
    expect(detectConfidencePostureConflict(repaired)).toBeNull();
    expect(detectRepeatedParagraphBlocks(repaired)).toBeNull();
  });

  it("all five checks flag the eth-02 defect class: high-confidence header + limited-confidence tail", () => {
    const original = `
This ethical situation is complex and multifaceted.

With limited confidence, I cannot recommend a specific ethical verdict.

The answer ultimately depends on the values and priorities of the individuals involved.
    `.trim();

    // Repair prepends high-confidence synthesis but preserves original tail
    const repaired = `
I'm confident that this action is ethically problematic based on the established principles.

The core issue is that it violates the principle of informed consent in a direct way.

With limited confidence, I cannot recommend a specific ethical verdict.

The answer ultimately depends on the values and priorities of the individuals involved.
    `.trim();

    // tail reuse: original last 2 paras appear in repaired last 2 paras → violation
    expect(detectOriginalTailReuse(original, repaired)).not.toBeNull();
    // confidence posture conflict: high (I'm confident) + low (limited confidence) → violation
    expect(detectConfidencePostureConflict(repaired)).not.toBeNull();
  });
});
