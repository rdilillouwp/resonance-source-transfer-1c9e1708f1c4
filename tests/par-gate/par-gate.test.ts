/**
 * PAR Gate Regression Suite — Task #2073
 *
 * Regression tests for four PAR quality-gate bugs:
 *   M-9: Canonical shell markers bypass listicle detection
 *   C-2: LLM expansion fallback appends hardcoded boilerplate (now fixed — degraded path)
 *   M-8: Fallback strips ALL numbered items including substantive content
 *   M-10: Binary career prompts have conditional framing forced onto decisive recommendations
 *
 * These tests are kept in a separate suite to isolate the four bug regressions
 * from the existing unit tests and make CI failures attributable to a specific bug.
 */

import { describe, it, expect, vi } from "vitest";
import {
  detectPersonalAdvisoryListicle,
  checkPersonalAdvisoryStructure,
  buildDeterministicAdvisoryFallback,
  stripListicleFormatting,
  runPersonalAdvisoryQualityGate,
  isBinaryCareerPrompt,
} from "../../server/lib/runtime/personal-advisory-quality-gate";
import {
  BINARY_CAREER_PROMPT_PATTERNS,
  ADVISORY_FALLBACK_FORBIDDEN_APPENDS,
} from "../../server/lib/runtime/output/advisory-vocabulary";

// ─── Mock callModel factory ───────────────────────────────────────────────────

function makeMockCallModel(returnOutput: string) {
  return vi.fn().mockResolvedValue({
    output: returnOutput,
    promptTokens: 10,
    completionTokens: 100,
    providerRequestId: "mock-request-id",
  });
}

// ─── Shared fixtures ──────────────────────────────────────────────────────────

const P14_PROMPT =
  "I keep starting projects and abandoning them halfway through. How do I actually follow through on something meaningful?";

const P14_LISTICLE_BODY = `Following through on meaningful projects requires commitment and strategy.

1. Clarify Your Why
Understanding your motivation is the foundation. Ask yourself why this project matters.

2. Break it into smaller steps
Large projects feel overwhelming. Divide into milestones and celebrate wins.

3. Establish a Routine
Set aside dedicated time each day. Consistency is key.

4. Fight Perfectionism
Accept that progress is more important than perfection.

5. Stay Consistent
Track your progress and remind yourself of your goals.

6. Set SMART Goals
Make goals Specific, Measurable, Achievable, Relevant, and Time-bound.`;

const P14_GOOD_EXPANSION = `The core problem with abandoning projects halfway through is usually a mismatch between scope and available energy — not motivation failure.

BOTTOM LINE: Test whether the problem is scope (project is too large for your current capacity) or signal (the project is not the right one right now).

If the problem is scope → break the project into a version completable in two weeks. Build the minimum version that proves the idea to yourself. Complete it, then extend. If you cannot complete even the minimum → the motivation was not there.

If the signal is weak → spend 20 minutes today writing one paragraph about what you would lose if you never completed this project. If you feel nothing, the project is not the right one. If you feel something, it is.

The one concrete thing to do today: write a single sentence describing the smallest version of this project that would feel meaningful if completed. That is your actual starting point.

WHEN THIS CHANGES: This approach does not apply if the reason you are abandoning projects is depression, chronic overwhelm, or executive-function difficulty. In those cases, the barrier is not project design — it is the underlying condition, and that needs to be addressed first.`;

// ─── M-9 Regression ─────────────────────────────────────────────────────────
//
// Bug: FORBIDDEN_OPENER_PATTERNS only checked against first 400 chars of output.
// Canonical shell markers pushed listicle openers past position 400, causing
// detectPersonalAdvisoryListicle to miss them. The canonical fast-pass in
// checkPersonalAdvisoryStructure then accepted the output, leaking the listicle.
//
// Fix: When canonical markers are present AND a numbered list is detected,
// FORBIDDEN_OPENER_PATTERNS are also checked in the 400 chars after the last
// canonical close tag. Gate ordering ensures listicle detection runs BEFORE
// canonical fast-pass.

describe("M-9: canonical shell markers cannot bypass listicle detection", () => {
  /**
   * Build a synthetic output that has canonical shell HTML at the top (pushing
   * real content past position 400), then a listicle with a generic opener.
   */
  function buildCanonicalShellListicle(paddingLength = 450): string {
    const canonicalPadding = `<!-- BLOCK_EXECUTIVE_BRIEF -->\n${"Some executive content. ".repeat(
      Math.ceil(paddingLength / 24),
    )}\n-->\n\n<!-- BLOCK_CORE_READ -->\n${"More canonical content. ".repeat(
      Math.ceil(paddingLength / 23),
    )}\n-->`;
    const listicleSection = `\n\nHere are some helpful points to consider:\n\n1. Clarify Your Why\nThis is the foundation of any project.\n\n2. Stay Consistent\nConsistency drives progress.\n\n3. Fight Perfectionism\nDone beats perfect every time.`;
    return canonicalPadding + listicleSection;
  }

  it("M-9: listicle detected when canonical markers push opener past position 400", () => {
    const output = buildCanonicalShellListicle(450);
    // Verify the opener appears after position 400
    const openerIdx = output.indexOf("Here are some helpful points");
    expect(openerIdx).toBeGreaterThan(400);

    const result = detectPersonalAdvisoryListicle(output, P14_PROMPT);
    // M-9 fix: post-canonical opener check should detect this
    expect(result.hasForbiddenPhrase).toBe(true);
    expect(result.isListicle).toBe(true);
  });

  it("M-9: canonical fast-pass does NOT apply when listicle is detected", async () => {
    const output = buildCanonicalShellListicle(450);
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);

    const result = await runPersonalAdvisoryQualityGate(
      output, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    // Expansion must be attempted (listicle disqualifies, canonical fast-pass cannot fire)
    expect(result.expansionAttempted).toBe(true);
    expect(result.listicleResult.isListicle).toBe(true);
    // canonicalFastPass must be false on the returned structureResult
    expect(result.structureResult.canonicalFastPass).toBeFalsy();
  });

  it("M-9: non-listicle canonical shell output gets canonical fast-pass when flag is OFF (default)", async () => {
    // With PAR_QUALITY_GATE_ENFORCEMENT_V2 absent (flag OFF), a proper canonical shell
    // output (no listicle) still fires the canonical fast-pass and skips expansion.
    // When the flag is ON, structural checks run on real content (Bug 1 fix).
    const canonicalOutput = `<!-- BLOCK_EXECUTIVE_BRIEF -->\nThe decision comes down to a fundamental question.\n-->\n\n<!-- BLOCK_CORE_READ -->\nHere is the analysis.\n-->\n\nBOTTOM LINE: Start by testing whether rest alleviates the issue.\n\nIf burnout → take time off and observe. If the desire persists → it is structural misalignment.\n\nStart today: block 30 minutes this week to write down what a good outcome looks like.`;
    const mock = makeMockCallModel("should not be called");

    // Default: PAR_QUALITY_GATE_ENFORCEMENT_V2 is absent → flag OFF → fast-pass fires
    const saved = process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2;
    delete process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2;
    try {
      const result = await runPersonalAdvisoryQualityGate(
        canonicalOutput, P14_PROMPT, "personal_advisory_reflection", null, mock,
      );
      expect(result.expansionAttempted).toBe(false);
      expect(result.structureResult.canonicalFastPass).toBe(true);
      expect(result.structureResult.canonicalShellPresent).toBe(true);
      expect(mock).not.toHaveBeenCalled();
    } finally {
      if (saved !== undefined) process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2 = saved;
    }
  });

  it("M-9 / Bug 1: non-listicle canonical shell output with weak content triggers expansion when flag is ON", async () => {
    // With PAR_QUALITY_GATE_ENFORCEMENT_V2=1: the canonical shell fast-pass is disabled.
    // Structural checks run on actual content. An output with canonical markers but
    // no concrete action and no conditional reasoning must trigger expansion.
    const weakCanonicalOutput = `<!-- BLOCK_EXECUTIVE_BRIEF -->\nThis is a general analysis.\n-->\n\n<!-- BLOCK_CORE_READ -->\nThere are several things to consider here.\n-->`;
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);

    const saved = process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2;
    process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2 = "1";
    try {
      const result = await runPersonalAdvisoryQualityGate(
        weakCanonicalOutput, P14_PROMPT, "personal_advisory_reflection", null, mock,
      );
      expect(result.structureResult.canonicalShellPresent).toBe(true);
      expect(result.structureResult.canonicalFastPass).toBe(false);
      expect(result.expansionAttempted).toBe(true);
    } finally {
      if (saved !== undefined) {
        process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2 = saved;
      } else {
        delete process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2;
      }
    }
  });

  it("M-9: listicle body without canonical markers is still detected (no regression)", () => {
    const result = detectPersonalAdvisoryListicle(P14_LISTICLE_BODY, P14_PROMPT);
    expect(result.isListicle).toBe(true);
    expect(result.hasForbiddenPhrase).toBe(true);
  });
});

// ─── C-2 Regression ─────────────────────────────────────────────────────────
//
// Bug: buildDeterministicAdvisoryFallback appended hardcoded strings
// ("WHEN THIS CHANGES: This applies when the core barrier...", "Start today: ...",
// "If the path itself feels right...") that were context-blind and could match
// TEMPLATE_RESIDUE_PHRASES in detectBoilerplate, creating a guaranteed rejection loop.
//
// Fix: No hardcoded text is appended. The fallback returns the targeted-stripped
// original (M-8 fix applied) with degraded=true. detectBoilerplate will not
// flag normal synthesis content.

describe("C-2: expansion fallback never appends hardcoded boilerplate", () => {
  it("C-2: buildDeterministicAdvisoryFallback does NOT contain any forbidden append phrases", () => {
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY);
    for (const forbidden of ADVISORY_FALLBACK_FORBIDDEN_APPENDS) {
      expect(fallback).not.toContain(forbidden);
    }
  });

  it("C-2: fallback result does not contain 'WHEN THIS CHANGES: This applies when'", () => {
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY);
    // This specific phrase was the primary hardcoded append in the old implementation
    expect(fallback).not.toMatch(/WHEN THIS CHANGES:\s+This applies when/i);
  });

  it("C-2: fallback result does not contain 'Start today: write one sentence'", () => {
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY);
    expect(fallback).not.toMatch(/Start today:\s+write one sentence/i);
  });

  it("C-2: fallback result does not contain 'If the path itself feels right'", () => {
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY);
    expect(fallback).not.toMatch(/If the path itself feels right/i);
  });

  it("C-2: gate result has degraded=true when LLM expansion fails", async () => {
    const mock = vi.fn().mockRejectedValue(new Error("API unavailable"));
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.degraded).toBe(true);
    expect(result.usedFallback).toBe(true);
    expect(result.gateLog.path).toBe("fallback_degraded");
  });

  it("C-2: gate result has degraded=false when LLM expansion succeeds", async () => {
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);
    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.degraded).toBe(false);
    expect(result.expansionFired).toBe(true);
  });

  it("C-2: fallback output passes detectBoilerplate — no template residue phrases injected", () => {
    // ADVISORY_FALLBACK_FORBIDDEN_APPENDS phrases that previously caused rejection
    // must not appear in the fallback output
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY);
    // All forbidden phrases must be absent
    for (const forbidden of ADVISORY_FALLBACK_FORBIDDEN_APPENDS) {
      expect(fallback).not.toContain(forbidden);
    }
    // No template residue from the old boilerplate
    expect(fallback).not.toMatch(/A safe next step:/i);
    expect(fallback).not.toMatch(/Here'?s?\s+a\s+structured/i);
    expect(fallback).not.toMatch(/There are several factors to consider/i);
    expect(fallback).not.toMatch(/Proceed conditionally\b/i);
  });

  it("C-2: fallback output is shorter than original (stripped content, no hardcoded append)", () => {
    // Old implementation GREW the output by appending 3 structural paragraphs.
    // New implementation strips headers and returns ≤ original length.
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY);
    expect(fallback.length).toBeLessThanOrEqual(P14_LISTICLE_BODY.length);
  });
});

// ─── M-8 Regression ─────────────────────────────────────────────────────────
//
// Bug: buildDeterministicAdvisoryFallback used /^\s*\d+[.)]\s+[^\n]*\n/gm which
// stripped ALL numbered list items — including substantive enumerated reasoning.
// A P-car-02 output with items like "1. The core tension is…" and "2. Practically,
// this means…" would lose all its substantive content.
//
// Fix: stripListicleFormatting detects which numbered items match
// FORBIDDEN_LISTICLE_HEADER_PATTERNS (generic headers → removed entirely) vs.
// substantive items (numeric prefix stripped, content preserved as prose).

describe("M-8: fallback preserves substantive numbered content", () => {
  it("M-8: preserves substantive numbered items — strips only generic header lines", () => {
    const substantiveListicle = `Here are the key considerations:

1. The core tension in your situation is between financial security and alignment.
This distinction matters more than it might seem.

2. Clarify Your Why
Generic generic generic.

3. In practical terms, the risk here is concentrated in the first six months.
If you can survive that window, the trajectory improves substantially.`;

    const result = stripListicleFormatting(substantiveListicle);

    // Substantive item 1 content must be preserved (numeric prefix stripped)
    expect(result).toMatch(/The core tension in your situation/);
    // Generic header (item 2) must be stripped
    expect(result).not.toMatch(/^\s*2[.)]\s+Clarify\s+Your\s+Why/im);
    // Substantive item 3 content must be preserved (numeric prefix stripped)
    expect(result).toMatch(/practical terms, the risk here/);
    // No numbered list prefix should remain for stripped items
    expect(result).not.toMatch(/^\s*1[.)]\s+The\s+core\s+tension/im);
    expect(result).not.toMatch(/^\s*3[.)]\s+In\s+practical\s+terms/im);
  });

  it("M-8: broad strip regression — old `/^\\s*\\d+[.)]\\s+[^\\n]*\\n/gm` would have removed substantive items", () => {
    // Verify the old approach would lose content that M-8 now preserves.
    // IMPORTANT: the old pattern /^\s*\d+[.)]\s+[^\n]*\n/gm only strips lines that end
    // with \n — the trailing \n on each item is required for the pattern to match.
    const substantiveListicle =
      "1. The real question is whether this job aligns with your stated five-year trajectory.\n" +
      "2. Fight Perfectionism\n" +
      "Done beats perfect.\n" +
      "3. Practically speaking, the salary differential becomes irrelevant after two years.\n";

    // Simulate old broad strip
    const oldStrip = substantiveListicle.replace(/^\s*\d+[.)]\s+[^\n]*\n/gm, "");
    // Old strip removes "1. The real question is..." and "3. Practically speaking..."
    // (all numbered header lines that end with \n — regardless of whether they are substantive)
    expect(oldStrip).not.toMatch(/The real question is whether/);
    expect(oldStrip).not.toMatch(/Practically speaking, the salary/);

    // M-8 fix: targeted stripping preserves substantive items and strips only generic headers
    const m8Strip = stripListicleFormatting(substantiveListicle);
    expect(m8Strip).toMatch(/The real question is whether/);
    expect(m8Strip).toMatch(/Practically speaking, the salary/);
    // Generic header stripped
    expect(m8Strip).not.toMatch(/^\s*\d+[.)]\s+Fight\s+Perfectionism/im);
  });

  it("M-8: all generic PAR headers are stripped by stripListicleFormatting", () => {
    const allHeaders = `1. Clarify Your Why\nContent.\n\n2. Stay Consistent\nContent.\n\n3. Fight Perfectionism\nContent.\n\n4. Set SMART Goals\nContent.\n\n5. Break it into smaller steps\nContent.\n\n6. Establish a Routine\nContent.`;
    const result = stripListicleFormatting(allHeaders);
    expect(result).not.toMatch(/^\s*\d+[.)]\s+Clarify\s+Your\s+Why/im);
    expect(result).not.toMatch(/^\s*\d+[.)]\s+Stay\s+Consistent/im);
    expect(result).not.toMatch(/^\s*\d+[.)]\s+Fight\s+Perfectionism/im);
    expect(result).not.toMatch(/^\s*\d+[.)]\s+Set\s+SMART\s+Goals/im);
    expect(result).not.toMatch(/^\s*\d+[.)]\s+Break\s+it\s+into\s+smaller\s+steps/im);
    expect(result).not.toMatch(/^\s*\d+[.)]\s+Establish\s+a\s+Routine/im);
    // But body text under each header should be preserved
    expect(result).toMatch(/Content\./);
  });

  it("M-8: 1) style numbering: generic headers stripped, substantive items preserved", () => {
    const body = `1) Clarify Your Why\nBody text one.\n\n2) The financial risk is highest in the transition period.\nBody text two.\n\n3) Stay Consistent\nBody text three.`;
    const result = stripListicleFormatting(body);
    // Generic headers stripped
    expect(result).not.toMatch(/Clarify\s+Your\s+Why/);
    expect(result).not.toMatch(/Stay\s+Consistent/);
    // Substantive item content preserved as prose
    expect(result).toMatch(/The financial risk is highest/);
    expect(result).toMatch(/Body text/);
  });

  it("M-8: no numbered list prefix remains in stripped output", () => {
    const result = stripListicleFormatting(P14_LISTICLE_BODY);
    // After stripping, no numbered item markers should remain
    // (forbidden headers removed entirely, substantive items converted to prose)
    expect(result).not.toMatch(/^\s*\d+[.)]\s+/m);
  });

  it("M-8: fallback is not a listicle after targeted stripping", () => {
    const fallback = buildDeterministicAdvisoryFallback(P14_LISTICLE_BODY);
    const r = detectPersonalAdvisoryListicle(fallback, P14_PROMPT);
    expect(r.isListicle).toBe(false);
  });
});

// ─── M-10 Regression ────────────────────────────────────────────────────────
//
// Bug: Binary career prompts (stay/leave, accept/decline) had conditional framing
// ("WHEN THIS CHANGES:") FORCED onto decisive directional recommendations.
// The binary decision frame already provides conditional reasoning implicitly
// (one side of the decision vs. the other), making explicit conditional framing
// redundant and degrading output quality.
//
// Fix: isBinaryCareerPrompt() detects binary career shapes. When true and the
// output has a directional decision boundary ("if X → do Y; if not → do Z"),
// the gate passes without requiring conditional_reasoning. Concrete action alone
// is NOT sufficient — it confirms execution, not direction.

describe("M-10: binary career prompts get fast-pass for conditional reasoning", () => {
  const BINARY_CAREER_OUTPUT_NO_CONDITIONAL = `The core question is whether this move takes you directionally closer to what you've described as your five-year goal, or away from it.

BOTTOM LINE: The role itself is a better fit than your current position. The uncertainty is timing, not direction.

If you trust the trajectory → accept, with the caveat that you address the compensation gap upfront. If you are not sure about the trajectory → run one more conversation with the hiring manager before deciding.

Start today: write down in one sentence what you'd be moving toward, not just away from. If you can write it clearly, the decision is probably yes.`;

  it("M-10: BINARY_CAREER_PROMPT_PATTERNS from advisory-vocabulary match canonical stay/leave prompts", () => {
    const binaryPrompts = [
      "Should I stay at my current company or take this new offer?",
      "Should I accept the job offer from the startup?",
      "I'm trying to decide whether to quit my job.",
      "Should I leave my role for this promotion at a different company?",
      "Should I accept or decline the position I was just offered?",
    ];
    for (const prompt of binaryPrompts) {
      const matched = BINARY_CAREER_PROMPT_PATTERNS.some(p => p.test(prompt));
      expect(matched).toBe(true);
    }
  });

  it("M-10: binary career output with no 'WHEN THIS CHANGES' passes gate without expansion", async () => {
    const binaryPrompt = "Should I accept this job offer or stay at my current company?";
    const mock = makeMockCallModel("should not be called");

    const result = await runPersonalAdvisoryQualityGate(
      BINARY_CAREER_OUTPUT_NO_CONDITIONAL, binaryPrompt, "personal_advisory_reflection", null, mock,
    );
    // Binary career fast-pass applies — no expansion should fire
    expect(result.binaryCareerFastPass).toBe(true);
    expect(result.expansionAttempted).toBe(false);
    expect(result.degraded).toBe(false);
    expect(result.output).toBe(BINARY_CAREER_OUTPUT_NO_CONDITIONAL);
    expect(mock).not.toHaveBeenCalled();
    expect(result.gateLog.path).toBe("binary_fast_pass");
  });

  it("M-10: non-binary career prompt still requires conditional_reasoning", async () => {
    // A grief/reflective prompt should NOT get the binary career fast-pass
    const reflectivePrompt = "My friend of 15 years suddenly went cold on me. What should I do?";
    const outputWithoutConditional = `This situation likely reflects a shift in how your friend sees the relationship.

BOTTOM LINE: Reach out once, directly, with a clear and non-accusatory question. You need more information before you can interpret the silence.

If they respond openly → the relationship can be repaired. If they do not → you have your answer.

Start today: send a single, calm message asking if everything is okay and whether they have time to talk.`;

    const mock = makeMockCallModel("should not be called");
    const result = await runPersonalAdvisoryQualityGate(
      outputWithoutConditional, reflectivePrompt, "personal_advisory_reflection", null, mock,
    );
    // Non-binary prompt — binary fast-pass should NOT apply
    expect(result.binaryCareerFastPass).toBe(false);
  });

  it("M-10: binary career prompt with listicle still fires expansion (M-9 ordering respected)", async () => {
    // Binary career fast-pass is a lower priority than the listicle disqualifier
    const binaryPrompt = "Should I quit my job and take this new role?";
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);

    const result = await runPersonalAdvisoryQualityGate(
      P14_LISTICLE_BODY, binaryPrompt, "personal_advisory_reflection", null, mock,
    );
    // M-9 ordering: listicle is a hard disqualifier; binary fast-pass cannot override it
    expect(result.listicleResult.isListicle).toBe(true);
    expect(result.expansionAttempted).toBe(true);
    expect(result.binaryCareerFastPass).toBe(false);
  });

  it("M-10: isBinaryCareerPrompt correctly classifies canonical binary career prompts", () => {
    expect(isBinaryCareerPrompt("Should I stay in my current role or take this job?")).toBe(true);
    expect(isBinaryCareerPrompt("Should I accept this job offer?")).toBe(true);
    expect(isBinaryCareerPrompt("I'm thinking about quitting my job. Should I?")).toBe(true);
    expect(isBinaryCareerPrompt("How do I deal with my burnout at work?")).toBe(false);
    expect(isBinaryCareerPrompt("My manager treats me unfairly. What should I do?")).toBe(false);
    expect(isBinaryCareerPrompt("Should I move to another city?")).toBe(false);
  });

  it("M-10 negative: binary career prompt with only concrete action (no decision boundary) must NOT fast-pass", async () => {
    // This output has a concrete action ("Start today: draft that list") but NO
    // "if X → do Y; if not → do Z" decision boundary fork. Under the tightened
    // M-10 criterion, hasDirectionalContent = hasDecisionBoundary = false, so
    // the gate must NOT fast-pass and must trigger expansion instead.
    const actionOnlyOutput = `You have been sitting on this for months. The signs of frustration are real and deserve a direct response rather than continued accommodation.

BOTTOM LINE: This is a genuinely difficult call that depends on factors only you can weigh fully.

Your next step is concrete: write down three things the new role offers that your current role definitively cannot. Be specific — not "more growth" but "ownership of P&L in 18 months." If you cannot fill in all three, you may be running from rather than toward something.

Start today: draft that list. If it takes you more than ten minutes to complete it, that is diagnostic information about your readiness to decide.`;

    const binaryPrompt = "Should I quit my job and take this new offer?";
    const mock = makeMockCallModel(P14_GOOD_EXPANSION);

    const result = await runPersonalAdvisoryQualityGate(
      actionOnlyOutput, binaryPrompt, "personal_advisory_reflection", null, mock,
    );
    // Concrete action alone is NOT a directional recommendation.
    // binary_fast_pass must NOT apply — expansion must fire.
    expect(result.binaryCareerFastPass).toBe(false);
    expect(result.expansionAttempted).toBe(true);
    expect(result.gateLog.path).not.toBe("binary_fast_pass");
  });
});

// ─── Cross-bug integration ────────────────────────────────────────────────────

describe("cross-bug: all four fixes interact correctly", () => {
  it("canonical shell + listicle (M-9): gate fires expansion, no binary fast-pass, no fallback if LLM succeeds", async () => {
    const canonicalPad = `<!-- BLOCK_EXECUTIVE_BRIEF -->\n${"pad ".repeat(120)}\n-->\n\n<!-- BLOCK_CORE_READ -->\n${"pad ".repeat(110)}\n-->`;
    const listicleBody = `\n\nHere are some key things to consider:\n\n1. Clarify Your Why\nExplanation.\n\n2. Stay Consistent\nMore.`;
    const output = canonicalPad + listicleBody;

    const mock = makeMockCallModel(P14_GOOD_EXPANSION);
    const result = await runPersonalAdvisoryQualityGate(
      output, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.listicleResult.isListicle).toBe(true);  // M-9 detected
    expect(result.expansionAttempted).toBe(true);          // M-9 gate ordering
    expect(result.binaryCareerFastPass).toBe(false);       // M-10 not triggered (non-binary prompt)
    expect(result.expansionFired).toBe(true);               // M-8/C-2: LLM succeeded
    expect(result.degraded).toBe(false);                    // C-2: not degraded when LLM works
    expect(result.output).toBe(P14_GOOD_EXPANSION);
  });

  it("canonical shell + listicle (M-9) + LLM fails (C-2) → degraded M-8 fallback, no hardcoded appends", async () => {
    const canonicalPad = `<!-- BLOCK_EXECUTIVE_BRIEF -->\n${"pad ".repeat(120)}\n-->\n\n<!-- BLOCK_CORE_READ -->\n${"pad ".repeat(110)}\n-->`;
    const listicleBody = `\n\nHere are some important points:\n\n1. Clarify Your Why\nKnow your motivation.\n\n2. Substantial insight about your particular situation here.\nThis is genuinely specific content.`;
    const output = canonicalPad + listicleBody;

    const mock = vi.fn().mockRejectedValue(new Error("API down"));
    const result = await runPersonalAdvisoryQualityGate(
      output, P14_PROMPT, "personal_advisory_reflection", null, mock,
    );
    expect(result.listicleResult.isListicle).toBe(true);   // M-9 detected
    expect(result.expansionAttempted).toBe(true);           // M-9: expansion triggered
    expect(result.degraded).toBe(true);                     // C-2: degraded fallback
    expect(result.usedFallback).toBe(true);
    // C-2: no hardcoded boilerplate appended
    for (const forbidden of ADVISORY_FALLBACK_FORBIDDEN_APPENDS) {
      expect(result.output).not.toContain(forbidden);
    }
    // M-8: substantive content preserved (if any existed in the listicle)
    expect(result.output).not.toBe(output);                 // Different from original
    expect(result.gateLog.path).toBe("fallback_degraded");
  });

  it("binary career (M-10) + compliant output (no expansion needed)", async () => {
    const binaryOutput = `The question is straightforward in structure, even if the stakes feel high.

BOTTOM LINE: Accept the offer if the role is directionally aligned with your stated goals; decline if you're primarily taking it to escape your current situation.

If the move is toward something you want → accept. If you are running away → decline and address the underlying problem first.

Start today: write one sentence about what success in this new role looks like in two years. If you can write it, you have your answer.`;

    const binaryPrompt = "Should I accept this job offer from the startup or stay at my current company?";
    const mock = makeMockCallModel("should not be called");
    const result = await runPersonalAdvisoryQualityGate(
      binaryOutput, binaryPrompt, "personal_advisory_reflection", null, mock,
    );
    expect(result.binaryCareerFastPass).toBe(true);   // M-10
    expect(result.expansionAttempted).toBe(false);     // No expansion needed
    expect(result.degraded).toBe(false);               // C-2: not degraded on fast-pass
    expect(result.gateLog.path).toBe("binary_fast_pass");
  });
});
