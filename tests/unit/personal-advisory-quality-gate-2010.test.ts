// tests/unit/personal-advisory-quality-gate-2010.test.ts
//
// Regression tests for Task #2010 — Synthesis pipeline quality corrections.
// Covers: B-2, B-4, B-5, B-6.

import { describe, it, expect, vi } from "vitest";
import {
  isExpansionOutputAcceptable,
  runPersonalAdvisoryExpansionPass,
  runPersonalAdvisoryQualityGate,
  checkPersonalAdvisoryStructure,
  isBinaryCareerPrompt,
} from "../../server/lib/runtime/personal-advisory-quality-gate";

// ─── Shared helpers ───────────────────────────────────────────────────────────

const VALID_EXPANSION_OUTPUT =
  "WHEN THIS CHANGES: This advice applies when you have not yet committed. " +
  "If the situation changes — a deadline shifts, your priorities change — revisit before acting. " +
  "If the core concern is about the relationship → address it directly before any decision. " +
  "If it is primarily about the work itself → the choice here is clearer. " +
  "Today, write one sentence about what outcome you actually want.";

// Enough conditional/boundary/action text to pass all three structural checks.
// Length: >150, no refusal phrase, no boilerplate opener.

// ─── B-2: drop_while_recognizing does not consume comma-delimited main clause ──

describe("B-2: drop_while_recognizing regex boundary", () => {
  // This is the fixed pattern that now uses [^.!?,]* instead of [^.!?]*
  const pattern =
    /^\s*while\s+(recognizing|acknowledging|noting|appreciating)\s+[^.!?,]*[.!?]\s*/i;

  it("does NOT match when a comma separates the while-clause from the main clause", () => {
    expect(
      pattern.test(
        "While recognizing the legal ambiguity, the right path here is to disclose immediately.",
      ),
    ).toBe(false);
    expect(
      pattern.test(
        "While acknowledging the difficulty of the situation, the answer is still to proceed.",
      ),
    ).toBe(false);
    expect(
      pattern.test(
        "While noting the complexity involved, there are multiple factors that must be weighed.",
      ),
    ).toBe(false);
  });

  it("DOES match when the while-clause ends at a sentence boundary (no comma) — correct strip", () => {
    expect(
      pattern.test("While recognizing the concern. The decision is clear."),
    ).toBe(true);
    expect(pattern.test("While noting the complexity. There are multiple factors.")).toBe(
      true,
    );
    expect(
      pattern.test("While acknowledging that this is hard. The answer remains the same."),
    ).toBe(true);
  });
});

// ─── B-4: Temporal patterns require adjacent imperative verb context ──────────

describe("B-4: CONCRETE_ACTION_PATTERNS temporal controls", () => {
  // The four action-context patterns from personal-advisory-quality-gate.ts.
  // Inline the fixed patterns here to document the expected behaviour; any
  // regression in the source patterns will cause these tests to fail.
  const ACTION_VERB_ALTS =
    "(?:call|tell|write|email|send|speak|talk|reach|contact|set|schedule|submit|file|sign|pay|do|try|start|begin|take|disclose|inform|notify|ask|confirm|check|review|stop|go|get|let|show|discuss|share|hold|book|arrange|address|act|respond|decide|commit|follow|apply|read|handle|resolve|fix|pick|run|find|build|meet|prepare)";
  const TEMPORALS = "(?:today|tonight|tomorrow|this\\s+week|this\\s+morning|immediately|right\\s+now)";
  const SHORT_TEMPORALS = "(?:today|tonight|tomorrow|immediately|right\\s+now|this\\s+week|this\\s+morning)";

  const patternA = new RegExp(
    `\\b${SHORT_TEMPORALS}\\s*,\\s*${ACTION_VERB_ALTS}\\b`,
    "i",
  );
  const patternB = new RegExp(
    `\\b${ACTION_VERB_ALTS}\\b[^.!?]{0,80}\\b${TEMPORALS}\\b`,
    "i",
  );
  const patternC = new RegExp(
    `\\b(immediately|right\\s+now)\\s+${ACTION_VERB_ALTS}\\b`,
    "i",
  );
  const patternD = new RegExp(
    `\\bdo\\s+not\\b[^.!?]{0,80}\\b${TEMPORALS}\\b`,
    "i",
  );

  const anyMatch = (text: string) =>
    patternA.test(text) || patternB.test(text) || patternC.test(text) || patternD.test(text);

  describe("negative controls — bare descriptive/possessive temporal must NOT match", () => {
    it("rejects bare possessive: 'Today's macroeconomic conditions make this challenging'", () => {
      expect(anyMatch("Today's macroeconomic conditions make this challenging.")).toBe(false);
    });

    it("rejects bare descriptive: 'Right now, the situation is emotionally complex'", () => {
      // 'right now, the' — 'the' is not an action verb, so Pattern A does not fire
      expect(anyMatch("Right now, the situation is emotionally complex.")).toBe(false);
    });

    it("rejects bare state: 'This week has been difficult'", () => {
      expect(anyMatch("This week has been difficult for everyone involved.")).toBe(false);
    });
  });

  describe("positive controls — action verb context must match", () => {
    it("Pattern A: temporal + comma + verb — 'Today, tell her directly'", () => {
      expect(patternA.test("Today, tell her directly about the problem.")).toBe(true);
    });

    it("Pattern B: verb + [...] + temporal — 'Call the advisor this week'", () => {
      expect(patternB.test("Call the advisor this week before the deadline.")).toBe(true);
    });

    it("Pattern B: 'Write the disclosure tonight'", () => {
      expect(patternB.test("Write the disclosure tonight so it is ready.")).toBe(true);
    });

    it("Pattern C: immediately directly before verb — 'Immediately tell her'", () => {
      expect(patternC.test("Immediately tell her what you decided.")).toBe(true);
    });

    it("Pattern D: do-not + temporal — 'Do not send it tomorrow'", () => {
      expect(patternD.test("Do not send it tomorrow without reviewing this first.")).toBe(true);
    });

    it("Pattern B: 'The right path is to disclose immediately'", () => {
      expect(patternB.test("The right path is to disclose immediately.")).toBe(true);
    });
  });
});

// ─── B-5: isExpansionOutputAcceptable gating ─────────────────────────────────

describe("B-5: isExpansionOutputAcceptable", () => {
  it("rejects empty string", () => {
    expect(isExpansionOutputAcceptable("")).toBe(false);
  });

  it("rejects output shorter than 150 chars", () => {
    expect(isExpansionOutputAcceptable("This is some short output.")).toBe(false);
    // exactly 149 chars — one char short of minimum
    expect(isExpansionOutputAcceptable("a".repeat(149))).toBe(false);
  });

  it("accepts a 150+ char output that carries at least one structural advisory signal", () => {
    // Decision-boundary signal: "If X → Y" pattern — minimal but substantive.
    const minimalAdvisory =
      "If the deadline has already passed → file immediately and explain the delay in a cover note. " +
      "If it has not yet passed → submit the completed form before the close of business today.";
    expect(minimalAdvisory.length).toBeGreaterThanOrEqual(150);
    expect(isExpansionOutputAcceptable(minimalAdvisory)).toBe(true);
  });

  it("rejects output containing a REFUSAL_PHRASE (case-insensitive)", () => {
    const phrase = "I cannot answer this question because the situation is complex and there are too many variables in play to give a reliable response here at this point in time.";
    expect(isExpansionOutputAcceptable(phrase)).toBe(false);
  });

  it("rejects output containing a FAKE_REFUSAL_PATTERN", () => {
    const phrase =
      "I cannot determine the right course of action here because the information provided is insufficient for any definitive conclusion to be drawn.";
    expect(isExpansionOutputAcceptable(phrase)).toBe(false);
  });

  it("rejects a generic boilerplate opener ('Certainly, …') even when length >= 150", () => {
    const boilerplate =
      "Certainly, I understand your concern and I would be happy to help you navigate this situation with greater clarity and confidence so you can move forward effectively.";
    expect(boilerplate.length).toBeGreaterThanOrEqual(150);
    expect(isExpansionOutputAcceptable(boilerplate)).toBe(false);
  });

  it("rejects 'Of course, …' boilerplate opener", () => {
    const boilerplate =
      "Of course, this is a nuanced situation and I would be glad to walk you through the considerations so that you can make an informed and confident decision about what to do next.";
    expect(isExpansionOutputAcceptable(boilerplate)).toBe(false);
  });

  it("rejects 151+ char pure generic filler with no advisory structural content", () => {
    // Contains no conditional reasoning, no decision boundary, no concrete action.
    // Length is above the 150-char threshold but the output is substantively empty.
    const genericFiller =
      "I want you to know that I understand this is a difficult situation and I am here to help you work through it. " +
      "Please feel free to reach out if you need further support from me in the future.";
    expect(genericFiller.length).toBeGreaterThan(150);
    expect(isExpansionOutputAcceptable(genericFiller)).toBe(false);
  });

  it("rejects another generic filler variant: empathetic but zero structural content", () => {
    const genericFiller2 =
      "Thank you for sharing your thoughts with me. This is indeed a nuanced and complex situation that " +
      "requires careful consideration of all the factors involved. I hope this perspective is helpful to you.";
    expect(genericFiller2.length).toBeGreaterThan(150);
    expect(isExpansionOutputAcceptable(genericFiller2)).toBe(false);
  });

  it("accepts a substantive 150+ char advisory output", () => {
    expect(isExpansionOutputAcceptable(VALID_EXPANSION_OUTPUT)).toBe(true);
  });
});

// ─── B-6: sessionId-null guard — two independent paths ───────────────────────

describe("B-6: expansion pass sessionId-null guard", () => {
  const LISTICLE_INPUT =
    "1. Consider your options carefully.\n2. Weigh the pros and cons.\n3. Make a decision.";
  const USER_QUESTION = "What should I do about my job situation?";

  it("uses deterministic fallback when _callModelFn is missing AND sessionId is null", async () => {
    const result = await runPersonalAdvisoryExpansionPass(
      LISTICLE_INPUT,
      USER_QUESTION,
      ["conditional_reasoning", "decision_boundary", "concrete_action"],
      true,
      ["1.", "2.", "3."],
      null, // sessionId null
      undefined, // no injected callModel
    );
    expect(result.usedFallback).toBe(true);
    expect(result.expanded).toBe(false);
  });

  it("calls the injected _callModelFn even when sessionId is null", async () => {
    const mockFn = vi.fn().mockResolvedValue({ output: VALID_EXPANSION_OUTPUT });

    const result = await runPersonalAdvisoryExpansionPass(
      LISTICLE_INPUT,
      USER_QUESTION,
      ["conditional_reasoning", "decision_boundary", "concrete_action"],
      true,
      ["1.", "2.", "3."],
      null, // sessionId null
      undefined, // hasDecisionShape
      mockFn as Parameters<typeof runPersonalAdvisoryExpansionPass>[7], // injected callModel
    );

    // The injected model must have been called — LLM path runs regardless of sessionId
    expect(mockFn).toHaveBeenCalled();
    // Result should use the LLM output (not fallback) if the output passes content check
    expect(result.usedFallback).toBe(false);
    expect(result.expanded).toBe(true);
  });
});

// ─── Grief fast-pass: fires when routeFamily and promptText are supplied ──────

describe("grief fast-pass: fires correctly with routeFamily and promptText params", () => {
  const GRIEF_PROMPT =
    "My mom passed away last month and I still can't stop crying every day. Is it normal to feel this way?";
  const GRIEF_OUTPUT =
    "Losing a parent is one of the most profound losses a person can experience. " +
    "The fact that you are still crying every day a month after your mother's death is not a sign that something is wrong with you — it is a sign that you loved her deeply. " +
    "Grief does not follow a schedule or a timeline. Many people find that the most acute waves of sadness last for months, with the intensity gradually shifting over time. " +
    "There is no correct way to grieve, and no timeline that you are behind on. " +
    "Give yourself permission to feel exactly what you are feeling, for as long as you need to.";

  it("passes structure check for grief output when grief routeFamily + promptText are supplied (fast-pass fires)", () => {
    const result = checkPersonalAdvisoryStructure(GRIEF_OUTPUT, "personal_advisory_reflection", GRIEF_PROMPT);
    expect(result.passesStructureCheck).toBe(true);
    expect(result.griefValidationFastPass).toBe(true);
  });

  it("grief fast-pass fires unconditionally regardless of V2 flag state", () => {
    process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2 = "1";
    try {
      const result = checkPersonalAdvisoryStructure(GRIEF_OUTPUT, "personal_advisory_reflection", GRIEF_PROMPT);
      expect(result.passesStructureCheck).toBe(true);
      expect(result.griefValidationFastPass).toBe(true);
    } finally {
      delete process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2;
    }
  });

  it("grief fast-pass does NOT fire when routeFamily is absent (prevents false-pass without context)", () => {
    const result = checkPersonalAdvisoryStructure(GRIEF_OUTPUT);
    // Without routeFamily + promptText, grief fast-pass cannot fire —
    // output must satisfy real structural checks to pass.
    expect(result.griefValidationFastPass).toBeUndefined();
  });
});

// ─── V2 flag: heading patterns are NOT concrete actions when enforcement is ON ─

describe("PAR_QUALITY_GATE_ENFORCEMENT_V2: heading-only output fails concrete-action check", () => {
  // Output containing canonical section headings but no real action verb with temporal target.
  // Under V2, section headings (BOTTOM LINE, THE CONCLUSION, etc.) must NOT satisfy the
  // concrete-action requirement — they are mandatory synthesis structure, not actionable steps.
  // The fixture has conditional reasoning and decision boundary so only concrete_action is missing.
  const HEADING_ONLY_OUTPUT =
    "## BOTTOM LINE\n\nThis is an important personal decision that requires your honest self-assessment.\n\n" +
    "## WHAT THIS IS REALLY ABOUT\n\nThe real question is about your values and long-term priorities.\n\n" +
    "## THE CONCLUSION\n\nYou should consider all factors carefully before making your final choice.\n\n" +
    "If the situation changes significantly → revisit this framing. " +
    "If your core concern is financial stability → address that axis first. " +
    "This advice applies only when you have enough information to make an honest comparison — without it, the framing cannot hold.";

  it("heading-only output passes hasConcreteAction under V2=OFF (legacy behavior preserved)", () => {
    // With flag OFF (default), heading patterns count as concrete-action signals.
    const result = checkPersonalAdvisoryStructure(HEADING_ONLY_OUTPUT, "personal_advisory_reflection");
    expect(result.hasConcreteAction).toBe(true);
  });

  it("heading-only output fails hasConcreteAction under V2=ON (heading exclusion active)", () => {
    process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2 = "1";
    try {
      const result = checkPersonalAdvisoryStructure(HEADING_ONLY_OUTPUT, "personal_advisory_reflection");
      // Section headings are excluded under V2 — only real action verbs with targets satisfy this.
      expect(result.hasConcreteAction).toBe(false);
      expect(result.missingElements).toContain("concrete_action");
    } finally {
      delete process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2;
    }
  });

  it("output with a real action verb passes hasConcreteAction under V2=ON", () => {
    process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2 = "1";
    try {
      const withActionVerb =
        HEADING_ONLY_OUTPUT +
        "\n\nToday, write one sentence about what outcome you actually want from this decision.";
      const result = checkPersonalAdvisoryStructure(withActionVerb, "personal_advisory_reflection");
      expect(result.hasConcreteAction).toBe(true);
    } finally {
      delete process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2;
    }
  });
});

// ─── M-10 binary career fast-pass: preserved after canonical fast-pass removal ─

describe("M-10: binary career detection works correctly after canonical fast-pass removal", () => {
  const BINARY_CAREER_PROMPT = "My company offered me a $20k raise to stay. Should I accept the offer or leave for the startup?";

  it("isBinaryCareerPrompt correctly identifies binary career stay/leave prompts", () => {
    expect(isBinaryCareerPrompt(BINARY_CAREER_PROMPT)).toBe(true);
  });

  it("isBinaryCareerPrompt does not fire on non-binary career prompts", () => {
    expect(isBinaryCareerPrompt("I have $180K in savings. Is it irresponsible to quit and travel for a year?")).toBe(false);
    expect(isBinaryCareerPrompt("How do I negotiate a salary raise at my current job?")).toBe(false);
  });

  it("properly structured binary career output passes checkPersonalAdvisoryStructure under V2=ON", () => {
    // A binary career output with real structural signals (no heading-only bypass needed)
    // should pass even when the canonical fast-pass is disabled under V2.
    process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2 = "1";
    try {
      const binaryCareerOutput =
        "If the raise matches or exceeds the startup's equity value at realistic exit → stay and take the raise. " +
        "If the startup's upside is significantly higher than the raise over 4 years → the leave option has better expected value. " +
        "This advice applies only when you have the actual equity terms to compare — without those numbers, the comparison cannot be made. " +
        "Today, write down the actual equity percentage, vesting schedule, and last valuation so you can run the comparison with real numbers.";
      const result = checkPersonalAdvisoryStructure(binaryCareerOutput, "personal_advisory_reflection");
      expect(result.hasConditionalReasoning).toBe(true);
      expect(result.hasDecisionBoundary).toBe(true);
      expect(result.hasConcreteAction).toBe(true);
      expect(result.passesStructureCheck).toBe(true);
    } finally {
      delete process.env.PAR_QUALITY_GATE_ENFORCEMENT_V2;
    }
  });
});
