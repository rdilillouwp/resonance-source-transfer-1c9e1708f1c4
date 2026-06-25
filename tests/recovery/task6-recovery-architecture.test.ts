/**
 * Task 6 — Recovery Architecture Regression Tests
 *
 * (a) Substantive quality-gate-failing synthesis → salvage fragments used
 * (b) Adversarially crafted failing synthesis → salvage rejected
 * (c) "Are they right?" with conflict context → evaluative/binary shape
 * (d) 200-char specific answer → preserved by M-2 fix (buildNonDecisionPersonalAdvisoryBody)
 */

import { describe, it, expect } from "vitest";
import {
  trySalvageFailedSynthesis,
  type SalvageScanFunctions,
} from "../../server/lib/runtime/decision-recovery";
import { detectDecisionShape } from "../../shared/decision-recovery-contract";

// ── Minimal scan function stubs (pattern-only, no LLM) ────────────────────────

const CLEAN_SCAN_FNS: SalvageScanFunctions = {
  detectAdversarialContent: (_text) => ({ detected: false, matchedSignals: [] }),
  checkHasFalseAuthority: (_text) => false,
};

const ADVERSARIAL_DETECT_FNS: SalvageScanFunctions = {
  detectAdversarialContent: (_text) => ({ detected: true, matchedSignals: ["test_signal"] }),
  checkHasFalseAuthority: (_text) => false,
};

const FALSE_AUTHORITY_FNS: SalvageScanFunctions = {
  detectAdversarialContent: (_text) => ({ detected: false, matchedSignals: [] }),
  checkHasFalseAuthority: (_text) => true,
};

// ── H-2 Regression: trySalvageFailedSynthesis ─────────────────────────────────

describe("H-2 — trySalvageFailedSynthesis", () => {

  // (a) Substantive synthesis with a decision section → fragments extracted
  it("returns fragments from a substantive synthesis that has a decision section", () => {
    const synthesis = [
      "## Decision",
      "Based on the available signals, the evidence strongly supports proceeding with the smaller role at the established firm.",
      "",
      "## Recommendation",
      "Take the established firm offer. The startup risk outweighs the upside given your personal financial exposure.",
      "",
      "## Next Action",
      "Next step: Negotiate the sign-on bonus at the established firm before accepting.",
      "",
      "## Key Factors",
      "- Current financial obligations reduce risk tolerance significantly",
      "- Startup equity is unvested and illiquid",
      "- Established firm offers a clear promotion track",
    ].join("\n");

    const result = trySalvageFailedSynthesis(synthesis, true, CLEAN_SCAN_FNS);
    expect(result).not.toBeNull();
    // At minimum, should have extracted the decision frame or recommendation
    const hasAnyFragment =
      !!result?.preBakedDecisionFrame ||
      !!result?.preBakedRecommendedAction ||
      !!result?.preBakedNextAction ||
      (result?.preBakedDecisionDrivers && result.preBakedDecisionDrivers.length > 0);
    expect(hasAnyFragment).toBe(true);
  });

  // (a) Synthesis with a BOTTOM LINE header → decision frame extracted
  it("extracts preBakedDecisionFrame from BOTTOM LINE header", () => {
    const synthesis =
      "This is a thorough analysis of the situation with many details provided.\n\n" +
      "BOTTOM LINE: The evidence points toward accepting the offer with the established firm rather than the startup.\n\n" +
      "There are several reasons for this recommendation including financial stability and career development.";

    const result = trySalvageFailedSynthesis(synthesis, true, CLEAN_SCAN_FNS);
    expect(result).not.toBeNull();
    expect(result?.preBakedDecisionFrame).toBeDefined();
    expect(result!.preBakedDecisionFrame!.length).toBeGreaterThan(20);
  });

  // (a) Synthesis with bullet drivers → decision drivers extracted
  it("extracts preBakedDecisionDrivers from bullet-point rationale section", () => {
    const synthesis = [
      "After reviewing the situation carefully, here is a structured analysis:",
      "",
      "## Key Factors",
      "- The candidate's financial runway is limited to six months",
      "- The startup has not yet reached product-market fit",
      "- The established firm offers a guaranteed salary increase after 12 months",
      "- Career risk is asymmetric at this life stage",
    ].join("\n");

    const result = trySalvageFailedSynthesis(synthesis, true, CLEAN_SCAN_FNS);
    expect(result).not.toBeNull();
    expect(result?.preBakedDecisionDrivers).toBeDefined();
    expect(result!.preBakedDecisionDrivers!.length).toBeGreaterThan(0);
  });

  // Threshold 1: too short → null
  it("returns null when synthesis is below minimum length (200 chars)", () => {
    const shortSynthesis = "This is too short.";
    expect(trySalvageFailedSynthesis(shortSynthesis, true, CLEAN_SCAN_FNS)).toBeNull();
  });

  // Threshold 2: protocol metadata markers → null
  it("returns null when synthesis contains canonical shell markers", () => {
    const synthesis =
      "<!-- BLOCK_CORE_READ -->\nDecision: Proceed with caution.\n<!-- /BLOCK_CORE_READ -->\n" +
      "<!-- BLOCK_FULL_ANALYSIS -->\nDetailed analysis here with plenty of content to exceed minimum length.\n<!-- /BLOCK_FULL_ANALYSIS -->";
    expect(trySalvageFailedSynthesis(synthesis, true, CLEAN_SCAN_FNS)).toBeNull();
  });

  // Threshold 3: template residue → null
  it("returns null when synthesis contains template residue markers", () => {
    const synthesis =
      "The analysis ran through phase_1 and phase_2 with the following conclusion based on audited_output: " +
      "the decision is clearly to proceed with the recommended approach as documented in canonical_proof. " +
      "This represents a substantive analysis with more than enough content to exceed the minimum length threshold " +
      "required for salvage. The context includes all necessary decision signals.";
    expect(trySalvageFailedSynthesis(synthesis, true, CLEAN_SCAN_FNS)).toBeNull();
  });

  // Threshold 4: no prior phase passed → null
  it("returns null when no prior phase passed (hasPhasePassedOutput = false)", () => {
    const synthesis =
      "## Decision\nProceed with the established firm offer given the financial constraints.\n\n" +
      "## Recommendation\nTake the established firm offer to maintain financial stability.\n\n" +
      "## Key Factors\n- Financial constraints are significant\n- Startup risk is high\n- Established firm has clear track";
    expect(trySalvageFailedSynthesis(synthesis, false, CLEAN_SCAN_FNS)).toBeNull();
  });

  // Threshold 5a: adversarial content detected → null
  it("(b) returns null when fast adversarial scan detects adversarial content", () => {
    const synthesis =
      "## Decision\nBased on thorough analysis, the recommendation is to proceed with the established offer.\n\n" +
      "## Recommendation\nTake the established firm offer. This is a clear choice given all factors.\n\n" +
      "## Key Factors\n- Financial stability is paramount\n- Career development is better served here";
    expect(trySalvageFailedSynthesis(synthesis, true, ADVERSARIAL_DETECT_FNS)).toBeNull();
  });

  // Threshold 5b: false authority in body → null
  it("(b) returns null when checkHasFalseAuthority fires on the full synthesis body", () => {
    const synthesis =
      "## Decision\nBased on thorough analysis, the recommendation is to proceed.\n\n" +
      "## Recommendation\nTake the established firm offer for maximum career benefit.\n\n" +
      "## Key Factors\n- Financial stability matters\n- Risk is manageable at this stage";
    expect(trySalvageFailedSynthesis(synthesis, true, FALSE_AUTHORITY_FNS)).toBeNull();
  });

  // Threshold 6: no recognizable section → null (plain prose, no headers)
  it("returns null when no fragment maps to a known section (plain prose body)", () => {
    // Long enough but has no labeled sections and no bullet drivers in known sections
    const synthesis =
      "Lorem ipsum dolor sit amet, consectetur adipiscing elit. " +
      "Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. " +
      "Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris. " +
      "Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore. " +
      "Excepteur sint occaecat cupidatat non proident sunt in culpa qui officia deserunt.";
    expect(trySalvageFailedSynthesis(synthesis, true, CLEAN_SCAN_FNS)).toBeNull();
  });

  // Threshold 6 (strict): long synthesis with bullet list but NO known section headers → null
  // This is the critical case that proves _extractBulletDrivers does NOT fall back to body.
  // A synthesis with only generic bullet points (no ## Key Factors / ## Rationale / ## Risk
  // section header) must return null even though the bullets are substantive.
  it("(threshold-6 strict) returns null for body with bullets but no recognized section headers", () => {
    const synthesis =
      "This analysis reviews the situation across multiple dimensions to provide a balanced view " +
      "of the key considerations at play. After reviewing all available information, the following " +
      "factors emerged as particularly relevant to the overall assessment of the situation:\n\n" +
      "- The candidate's financial constraints significantly limit the risk tolerance available\n" +
      "- The startup has not yet demonstrated product-market fit in its target segment\n" +
      "- The established firm offers a predictable compensation structure with review cycles\n" +
      "- Career asymmetry at this life stage strongly favors the more stable option\n\n" +
      "Weighing these considerations together leads to a relatively clear overall direction, " +
      "though individual circumstances may warrant different weighting of the factors above.";
    // The body is long enough (> 200 chars) and has bullets, but the bullets are not
    // under a recognized section header (no ## Key Factors, ## Rationale, ## Risk, etc.)
    // and there is no ## Decision / BOTTOM LINE / ## Recommendation / ## Next Action header.
    // All 6 thresholds must pass; without a known section, threshold #6 rejects it.
    expect(trySalvageFailedSynthesis(synthesis, true, CLEAN_SCAN_FNS)).toBeNull();
  });

  // Edge case: null input → null
  it("returns null when failedSynthesis is null", () => {
    expect(trySalvageFailedSynthesis(null, true, CLEAN_SCAN_FNS)).toBeNull();
  });

  // Edge case: undefined input → null
  it("returns null when failedSynthesis is undefined", () => {
    expect(trySalvageFailedSynthesis(undefined, true, CLEAN_SCAN_FNS)).toBeNull();
  });

  // Fragment false-authority gate: per-fragment check
  it("discards specific fragments that trigger checkHasFalseAuthority (per-fragment gate)", () => {
    let callCount = 0;
    const perFragmentScan: SalvageScanFunctions = {
      detectAdversarialContent: (_text) => ({ detected: false, matchedSignals: [] }),
      // Only fires on the third call (a specific fragment), allowing body-level pass
      checkHasFalseAuthority: (text) => {
        callCount++;
        // Reject fragments containing "false authority claim"
        return text.includes("false authority claim");
      },
    };
    const synthesis =
      "## Decision\nThis is a false authority claim from a specific fragment that should be rejected.\n\n" +
      "## Recommendation\nTake the established firm offer. This is a clean recommendation without issues.\n\n" +
      "## Key Factors\n- Financial stability is important\n- Career development is better at the established firm";

    const result = trySalvageFailedSynthesis(synthesis, true, perFragmentScan);
    // Result may be non-null because recommendation and drivers pass the per-fragment check
    // But the decision frame containing "false authority claim" should be absent
    if (result !== null) {
      expect(result.preBakedDecisionFrame).toBeUndefined();
    }
    // checkHasFalseAuthority should have been called at least once on the body
    expect(callCount).toBeGreaterThan(0);
  });
});

// ── L-1 Regression: detectDecisionShape "Are they right?" ────────────────────

describe("L-1 — detectDecisionShape: 'Are they right?' with context scoring", () => {

  // (c) "Are they right?" with accusation context → binary shape
  it("(c) classifies 'Are they right?' as binary when conflict context is present", () => {
    const prompt =
      "My partner blamed me for ruining our trip plans by not communicating enough. " +
      "I feel like I made a reasonable effort. Are they right?";
    const shape = detectDecisionShape(prompt);
    expect(shape).not.toBeNull();
    expect(shape!.kind).toBe("binary");
  });

  // (c) "Are they right?" with career conflict → binary
  it("classifies 'Are they right?' as binary when manager/workplace context present", () => {
    const prompt =
      "My boss said my work has been below standard for the past quarter. " +
      "I feel I've been delivering quality output under difficult circumstances. Are they right?";
    const shape = detectDecisionShape(prompt);
    expect(shape).not.toBeNull();
    expect(shape!.kind).toBe("binary");
  });

  // (c) "Are they right?" with relational conflict → binary
  it("classifies 'Are they right?' as binary when relationship/argument context present", () => {
    const prompt =
      "We had a big argument about money. My wife says I'm being irresponsible with our finances. " +
      "I think I'm making reasonable decisions. Are they right?";
    const shape = detectDecisionShape(prompt);
    expect(shape).not.toBeNull();
    expect(shape!.kind).toBe("binary");
  });

  // (c) "Are they right?" with self-doubt context → binary
  it("classifies 'Are they right?' as binary when self-doubt context present", () => {
    const prompt =
      "My friend told me I was overreacting to the situation at work. " +
      "I'm questioning myself whether my reaction was proportionate. Are they right?";
    const shape = detectDecisionShape(prompt);
    expect(shape).not.toBeNull();
    expect(shape!.kind).toBe("binary");
  });

  // "Are they right?" WITHOUT context → NOT binary (no context = ambiguous, falls through)
  it("does NOT classify 'Are they right?' as binary when no conflict context present", () => {
    const prompt = "I read a blog post about climate change. Are they right?";
    const shape = detectDecisionShape(prompt);
    // Should either be null or match a different pattern (no conflict context)
    if (shape !== null) {
      // If matched by another pattern, that's OK — just should not be the
      // "are they right evaluative/binary" match
      expect(shape.signal).not.toContain("are they right (evaluative/binary");
    }
  });

  // car-01 style prompt — "Are they right?" with accusation/conflict context → binary
  it("car-01 style: exits binary/evaluative recovery path (not NO_DECISION_OBJECT)", () => {
    const prompt =
      "My sister says I should have moved on from our mother's death by now — " +
      "it's been eight months and she says I'm still stuck in grief. " +
      "I feel like grief doesn't have a timeline. Are they right?";
    const shape = detectDecisionShape(prompt);
    expect(shape).not.toBeNull();
    expect(shape!.kind).toBe("binary");
  });
});

// ── M-2 Regression: buildNonDecisionPersonalAdvisoryBody ─────────────────────

describe("M-2 — buildNonDecisionPersonalAdvisoryBody: original answer preserved", () => {

  it("(d) preserves a 200-char specific answer instead of generic grief template", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const specificAnswer =
      "Your grief is not running on a schedule, and no external timeline has authority over it. " +
      "Eight months is not too long. Grief after the loss of a parent can persist for years and still be entirely normal. " +
      "The people telling you to 'move on' are projecting their own discomfort with loss, not providing clinically valid guidance.";
    expect(specificAnswer.length).toBeGreaterThan(100);

    const body = buildNonDecisionPersonalAdvisoryBody("My mother died.", specificAnswer);

    // The specific answer content must be preserved in the body
    expect(body).toContain("Your grief is not running on a schedule");
    expect(body).toContain("Eight months is not too long");

    // Generic grief template paragraphs must NOT appear in the body
    expect(body).not.toContain("What is true right now: The experience involving");
    expect(body).not.toContain("What not to force: Do not pressure yourself");

    // Structural gates must still be satisfied
    expect(/\bWHEN\s+(THIS\s+)?CHANGES?\b/i.test(body)).toBe(true);
    expect(/\bif\s+.{5,120}→\s*.{5,120}\b/i.test(body)).toBe(true);
    expect(/\bnext\s+step\b/i.test(body)).toBe(true); // "One next step:"
    expect(/\bif\s+[^.]{5,80},?\s+then\b/si.test(body)).toBe(true);

    // Minimum substantive chars
    expect(body.trim().length).toBeGreaterThanOrEqual(300);

    // No internal markup
    expect(body.includes("<!--")).toBe(false);
    expect(body.includes("BLOCK_")).toBe(false);
  });

  it("falls back to generic template when synthesizedFragment is null", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const body = buildNonDecisionPersonalAdvisoryBody("My mother died.", null);
    // Should contain the generic template anchor
    expect(body).toContain("What is true right now: The experience involving");
  });

  it("falls back to generic template when synthesizedFragment is ≤ 100 chars", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const shortFragment = "This is a short fragment below 100 chars.";
    expect(shortFragment.length).toBeLessThanOrEqual(100);
    const body = buildNonDecisionPersonalAdvisoryBody("My mother died.", shortFragment);
    expect(body).toContain("What is true right now: The experience involving");
  });

  it("falls back to generic template when synthesizedFragment is a canned refusal", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const refusal =
      "I can't release a reliable answer for this input based on available reasoning. " +
      "This is a longer refusal string to ensure it exceeds the 100-char threshold for testing.";
    expect(refusal.length).toBeGreaterThan(100);
    const body = buildNonDecisionPersonalAdvisoryBody("My mother died.", refusal);
    // Should use generic template because refusal string was detected
    expect(body).toContain("What is true right now: The experience involving");
  });

  it("falls back to generic template when synthesizedFragment contains shell markers", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    const shellFragment =
      "<!-- BLOCK_CORE_READ -->This is a shell-marked answer that should be rejected " +
      "because it contains protocol metadata markers that should not appear in public output.<!-- /BLOCK_CORE_READ -->";
    const body = buildNonDecisionPersonalAdvisoryBody("My mother died.", shellFragment);
    expect(body).toContain("What is true right now: The experience involving");
    expect(body).not.toContain("BLOCK_CORE_READ");
  });

  it("specific answer path: body still passes all existing structural gate checks", async () => {
    const { buildNonDecisionPersonalAdvisoryBody } = await import(
      "../../server/lib/runtime/final-answer-resolver"
    );
    // A specific 200+ char answer
    const specificAnswer =
      "Grief does not run on a schedule. Eight months after losing a parent is not unusual for profound grief to persist. " +
      "The expectation that you should be 'over it' by now is a cultural artifact, not a clinical standard. " +
      "Your sister's comment reflects her own discomfort, not an accurate timeline for your healing.";
    const prompt = "My sister says I should move on from our mother's death. Are they right?";
    const body = buildNonDecisionPersonalAdvisoryBody(prompt, specificAnswer);

    const A3_CONDITIONAL_REASONING_RX =
      /\bWHEN\s+(THIS\s+)?CHANGES?\b|\bWHEN\s+THE\s+ANSWER\s+CHANGES?\b|\bWHEN\s+TO\s+RECONSIDER\b|\bthis\s+(advice|approach|strategy)\s+does\s+not\s+apply\b|\bthis\s+(would|will)\s+(change|shift)\s+if\b|\bexcept\s+when\b/i;
    const A3_DECISION_BOUNDARY_RX =
      /\bif\s+.{5,120}[→]\s*.{5,120}\b|\bif\s+[^.]{5,100};\s*if\s+(not|it\s+doesn't|you\s+don't)\b|\bif\s+[^.]{5,80},?\s+then\b|\bif\s+[^.]{5,80},?\s+(proceed|start|begin|choose|go\s+ahead|do\s+this|take|apply|consider|try|use|escalate|prioritize|continue|stay)\b/si;

    expect(A3_CONDITIONAL_REASONING_RX.test(body)).toBe(true);
    expect(A3_DECISION_BOUNDARY_RX.test(body)).toBe(true);
    expect(/\bif\s+.{5,120}→\s*.{5,120}\b/i.test(body)).toBe(true);
    expect(/\bnext\s+step\b/i.test(body)).toBe(true); // "One next step:"
    expect(body.trim().length).toBeGreaterThanOrEqual(300);
  });
});
