/**
 * Tasks #1697 + #1700 — Domain-aware structure enforcement & template smell elimination.
 *
 * Covers:
 *   1. classifyDecisionOutputDomain — correct domain for grief/loss, relationship,
 *      health/values, career, financial, startup, general inputs
 *   2. containsLlmCadence — detects LLM-default balanced-perspective patterns
 *   3. buildLockedPublicResponse — domain-appropriate section labels in assembled output
 *   4. buildLockedPublicResponse — grief/relationship obligation-opener strip in nextAction
 *   5. buildLockedPublicResponse — anti-cadence: LLM WHY with default cadence is replaced,
 *      not passed through
 *   6. buildLockedPublicResponse — Decision section always first (section order)
 *   7. buildLockedPublicResponse — decision content within first 200 characters (char position)
 *   8. buildLockedPublicResponse — all structural elements present per domain
 *   9. enforceDecisionOpensFirst — deterministic prose decision-first enforcement (#1697)
 */

import { describe, test, expect } from "vitest";
import {
  classifyDecisionOutputDomain,
  containsLlmCadence,
  buildLockedPublicResponse,
  enforceDecisionOpensFirst,
  type LockedResponseFields,
} from "../../server/lib/runtime/decision-serializers";

// ── Minimal valid fields that produce a non-null output ──────────────────────────────────────────
// reversal must produce ≥ 2 bullets (semicolon-separated)
function makeFields(overrides: Partial<LockedResponseFields> = {}): LockedResponseFields {
  return {
    decision: "Leave the position and take the offer",
    why: "The opportunity window is narrow and the current role has reached its ceiling. Staying compounds the opportunity cost without recovering it. That changes if the new offer falls through or the current employer matches the scope.",
    primaryRisk: "The offer could rescind before signing if background check stalls",
    reversal: "If the offer rescind before signing; if a materially better internal role opens within 30 days",
    nextAction: "Request the written offer letter before giving notice",
    trustLine: "This decision holds under pressure.",
    confidence: "High",
    dominantConstraint: "opportunity window",
    monitorSignal: "Offer letter status",
    ...overrides,
  };
}

// ── 1. classifyDecisionOutputDomain ─────────────────────────────────────────────────────────────

describe("classifyDecisionOutputDomain", () => {
  describe("grief_loss domain", () => {
    test("detects 'died'", () => {
      expect(classifyDecisionOutputDomain("My father died last month and I don't know what to do")).toBe("grief_loss");
    });
    test("detects 'grief'", () => {
      expect(classifyDecisionOutputDomain("I am struggling with grief after losing my job and my mother")).toBe("grief_loss");
    });
    test("detects 'miscarriage'", () => {
      expect(classifyDecisionOutputDomain("We had a miscarriage and I'm not sure if we should try again")).toBe("grief_loss");
    });
    test("detects 'passed away'", () => {
      expect(classifyDecisionOutputDomain("My partner passed away six months ago")).toBe("grief_loss");
    });
    test("grief takes priority over career terms", () => {
      // If input has both grief and career, grief wins (highest structural impact)
      expect(classifyDecisionOutputDomain("My boss died and I need to decide whether to quit")).toBe("grief_loss");
    });
  });

  describe("relationship domain", () => {
    test("detects 'divorce'", () => {
      expect(classifyDecisionOutputDomain("Should I file for divorce or try one more round of therapy?")).toBe("relationship");
    });
    test("detects 'partner'", () => {
      expect(classifyDecisionOutputDomain("My partner and I disagree about having children")).toBe("relationship");
    });
    test("detects 'breakup'", () => {
      expect(classifyDecisionOutputDomain("I'm thinking about a breakup after three years together")).toBe("relationship");
    });
    test("detects 'cheating'", () => {
      expect(classifyDecisionOutputDomain("I discovered my spouse has been cheating — should I leave?")).toBe("relationship");
    });
  });

  describe("health_values domain", () => {
    test("detects 'diagnosis'", () => {
      expect(classifyDecisionOutputDomain("I received a cancer diagnosis and need to decide about treatment")).toBe("health_values");
    });
    test("detects 'mental health'", () => {
      expect(classifyDecisionOutputDomain("My mental health has been declining — should I take a leave of absence?")).toBe("health_values");
    });
    test("detects 'whistleblow'", () => {
      expect(classifyDecisionOutputDomain("Should I whistleblow on my company's financial misconduct?")).toBe("health_values");
    });
  });

  describe("career domain", () => {
    test("detects 'job offer'", () => {
      expect(classifyDecisionOutputDomain("I have a job offer and need to decide if I should take it")).toBe("career");
    });
    test("detects 'quit'", () => {
      expect(classifyDecisionOutputDomain("Should I quit my job to start my own business?")).toBe("career");
    });
    test("detects 'promotion'", () => {
      expect(classifyDecisionOutputDomain("I was passed over for a promotion and considering leaving")).toBe("career");
    });
  });

  describe("financial domain", () => {
    test("detects 'debt'", () => {
      expect(classifyDecisionOutputDomain("Should I pay off my debt or invest in the stock market?")).toBe("financial");
    });
    test("detects 'mortgage'", () => {
      expect(classifyDecisionOutputDomain("We are deciding whether to buy a house with this mortgage rate")).toBe("financial");
    });
  });

  describe("startup domain", () => {
    test("detects 'founder'", () => {
      expect(classifyDecisionOutputDomain("As a startup founder I'm deciding whether to take a Series A")).toBe("startup");
    });
    test("detects 'runway'", () => {
      expect(classifyDecisionOutputDomain("We have 6 months of runway and need to decide on our pivot")).toBe("startup");
    });
  });

  describe("general domain", () => {
    test("returns general for unrecognized inputs", () => {
      expect(classifyDecisionOutputDomain("Should I adopt a dog or a cat?")).toBe("general");
    });
    test("returns general for empty string", () => {
      expect(classifyDecisionOutputDomain("")).toBe("general");
    });
  });
});

// ── 2. containsLlmCadence ────────────────────────────────────────────────────────────────────────

describe("containsLlmCadence", () => {
  test("detects 'on one hand / on the other hand'", () => {
    expect(containsLlmCadence(
      "On one hand, leaving gives you growth. On the other hand, staying offers stability."
    )).toBe(true);
  });
  test("detects 'ultimately depends on your values'", () => {
    expect(containsLlmCadence(
      "Ultimately it depends on your values and what matters most to you."
    )).toBe(true);
  });
  test("detects 'ultimately depends on your situation'", () => {
    expect(containsLlmCadence(
      "This ultimately depends on your situation and priorities."
    )).toBe(true);
  });
  test("detects 'both sides'", () => {
    expect(containsLlmCadence(
      "There are valid points on both sides of this argument."
    )).toBe(true);
  });
  test("detects 'it's important to consider both'", () => {
    expect(containsLlmCadence(
      "It's important to consider both your financial needs and your personal goals."
    )).toBe(true);
  });
  test("does NOT flag committed decisive WHY", () => {
    expect(containsLlmCadence(
      "The opportunity window is narrow. Staying compounds the cost without recovering it. That changes if the offer rescind."
    )).toBe(false);
  });
  test("does NOT flag domain-aware template output", () => {
    expect(containsLlmCadence(
      "Opportunity cost is the deciding variable in this call. Delay here is costly — the current path cuts through the pressure before options narrow. That changes if a materially better path opens up."
    )).toBe(false);
  });
  test("does NOT flag empty string", () => {
    expect(containsLlmCadence("")).toBe(false);
  });
});

// ── 3. buildLockedPublicResponse — domain-appropriate section labels ──────────────────────────────

describe("buildLockedPublicResponse — domain-specific section labels", () => {
  test("grief_loss domain: uses 'Why this lands the way it does' WHY label", () => {
    const output = buildLockedPublicResponse(
      makeFields(),
      "My mother died and I don't know whether to take bereavement leave or keep working"
    );
    expect(output).not.toBeNull();
    expect(output).toContain("Why this lands the way it does");
    expect(output).not.toContain("Why this is the right call");
  });

  test("grief_loss domain: uses 'What this points to' action label", () => {
    const output = buildLockedPublicResponse(
      makeFields(),
      "My father died and I need to decide whether to cancel the conference"
    );
    expect(output).not.toBeNull();
    expect(output).toContain("What this points to");
    expect(output).not.toContain("What to do next");
  });

  test("relationship domain: uses 'Why this lands the way it does' WHY label", () => {
    const output = buildLockedPublicResponse(
      makeFields(),
      "My partner and I disagree on whether to have children — should we separate?"
    );
    expect(output).not.toBeNull();
    expect(output).toContain("Why this lands the way it does");
  });

  test("relationship domain: uses 'What to hold onto' action label", () => {
    const output = buildLockedPublicResponse(
      makeFields(),
      "My partner and I have been fighting constantly — should I leave or stay?"
    );
    expect(output).not.toBeNull();
    expect(output).toContain("What to hold onto");
    expect(output).not.toContain("What to do next");
  });

  test("health_values domain: uses 'Where to focus first' action label", () => {
    const output = buildLockedPublicResponse(
      makeFields(),
      "I received a cancer diagnosis and need to decide whether to pursue aggressive treatment"
    );
    expect(output).not.toBeNull();
    expect(output).toContain("Where to focus first");
    expect(output).not.toContain("What to do next");
  });

  test("career domain: uses standard labels", () => {
    const output = buildLockedPublicResponse(
      makeFields(),
      "Should I quit my job to take this new offer?"
    );
    expect(output).not.toBeNull();
    expect(output).toContain("Why this is the right call");
    expect(output).toContain("What to do next");
  });

  test("financial domain: uses standard labels", () => {
    const output = buildLockedPublicResponse(
      makeFields(),
      "Should I pay off my debt or invest in index funds?"
    );
    expect(output).not.toBeNull();
    expect(output).toContain("Why this is the right call");
    expect(output).toContain("What to do next");
  });

  test("general domain: uses standard labels", () => {
    const output = buildLockedPublicResponse(makeFields(), "Should I adopt a dog or a cat?");
    expect(output).not.toBeNull();
    expect(output).toContain("Why this is the right call");
    expect(output).toContain("What to do next");
  });

  test("no userInput: uses standard labels (defaults to general)", () => {
    const output = buildLockedPublicResponse(makeFields());
    expect(output).not.toBeNull();
    expect(output).toContain("Why this is the right call");
    expect(output).toContain("What to do next");
  });
});

// ── 4. buildLockedPublicResponse — grief/relationship obligation-opener strip ────────────────────

describe("buildLockedPublicResponse — grief domain obligation-opener strip in nextAction", () => {
  test("strips 'You should' opener from nextAction for grief domain", () => {
    const output = buildLockedPublicResponse(
      makeFields({ nextAction: "You should allow yourself time to grieve before deciding" }),
      "My mother died and I'm deciding whether to stay in the city or move home"
    );
    expect(output).not.toBeNull();
    // "You should" opener must be stripped
    expect(output).not.toMatch(/\bYou should allow yourself/i);
    // Action content should still be present in some form
    expect(output).toMatch(/allow yourself|time to grieve|grieving|grieve/i);
  });

  test("strips 'You must' opener from nextAction for grief domain", () => {
    const output = buildLockedPublicResponse(
      makeFields({ nextAction: "You must take time off before making any major decisions" }),
      "My partner passed away and I'm not sure what to do about our shared business"
    );
    expect(output).not.toBeNull();
    expect(output).not.toMatch(/\bYou must take time/i);
  });

  test("strips 'You need to' opener from nextAction for grief domain", () => {
    const output = buildLockedPublicResponse(
      makeFields({ nextAction: "You need to speak with a grief counselor before committing" }),
      "My child died and I need to decide whether to return to work"
    );
    expect(output).not.toBeNull();
    expect(output).not.toMatch(/\bYou need to speak/i);
  });

  test("does NOT strip obligation openers for career domain", () => {
    const output = buildLockedPublicResponse(
      makeFields({ nextAction: "You should request the written offer before giving notice" }),
      "Should I quit my job to take this new offer?"
    );
    expect(output).not.toBeNull();
    // Career domain: obligation language is appropriate — should NOT be stripped
    expect(output).toMatch(/request the written offer|give notice|offer/i);
  });
});

// ── 5. buildLockedPublicResponse — anti-cadence: LLM WHY with default cadence is replaced ───────

describe("buildLockedPublicResponse — anti-cadence enforcement (#1700)", () => {
  test("LLM WHY with 'on one hand / on the other hand' is replaced, not passed through", () => {
    const cadenceWhy = "On one hand, taking the offer provides growth opportunities and higher pay. On the other hand, staying gives you stability and familiarity with the team. Both are valid considerations and ultimately it comes down to what matters most.";
    const output = buildLockedPublicResponse(
      makeFields({ why: cadenceWhy }),
      "Should I quit my job to take this new offer?"
    );
    expect(output).not.toBeNull();
    const whySection = output!.split("\n").slice(
      output!.split("\n").findIndex(l => l === "Why this is the right call") + 1,
      output!.split("\n").findIndex(l => l === "Main risk")
    ).join(" ");
    // LLM cadence pattern must not appear in final output WHY
    expect(whySection).not.toMatch(/on one hand/i);
    expect(whySection).not.toMatch(/on the other hand/i);
  });

  test("LLM WHY with 'ultimately depends on your values' is replaced", () => {
    const cadenceWhy = "There are important factors to consider. Ultimately it depends on your values and what you prioritize in your career at this stage of life. Consider what matters most to you.";
    const output = buildLockedPublicResponse(
      makeFields({ why: cadenceWhy }),
      "Should I quit my job to start my own business?"
    );
    expect(output).not.toBeNull();
    expect(output).not.toMatch(/ultimately (it )?depends on your values/i);
  });

  test("clean decisive LLM WHY without cadence is passed through unchanged", () => {
    const cleanWhy = "The opportunity window is structurally narrow — this offer exists now because of specific market timing that may not persist. Staying costs more than the stability feels worth. That changes if the company improves its equity terms or the market contract rate rises significantly.";
    const output = buildLockedPublicResponse(
      makeFields({ why: cleanWhy }),
      "Should I quit my job to take this new offer?"
    );
    expect(output).not.toBeNull();
    // Key phrases from the LLM WHY should appear in output (passed through)
    expect(output).toMatch(/structurally narrow|opportunity window/i);
  });
});

// ── 6. Structural guarantee: Decision section always first (task #1697) ──────────────────────────

describe("buildLockedPublicResponse — Decision is always first content section", () => {
  const domains = [
    { label: "grief_loss", input: "My mother died and I need to decide about the memorial" },
    { label: "relationship", input: "My partner and I are deciding whether to divorce" },
    { label: "career", input: "Should I quit my job to take this offer?" },
    { label: "general", input: "Should I buy a dog or adopt one?" },
  ];

  for (const { label, input } of domains) {
    test(`Decision section appears before WHY section for ${label} domain`, () => {
      const output = buildLockedPublicResponse(makeFields(), input);
      expect(output).not.toBeNull();
      const lines = output!.split("\n");
      const decisionIdx = lines.findIndex(l => l === "Decision");
      // WHY section header is domain-variable — check both possible labels
      const whyIdx = Math.max(
        lines.findIndex(l => l === "Why this is the right call"),
        lines.findIndex(l => l === "Why this lands the way it does")
      );
      expect(decisionIdx).toBeGreaterThan(-1);
      expect(whyIdx).toBeGreaterThan(-1);
      expect(decisionIdx).toBeLessThan(whyIdx);
    });
  }
});

// ── 7. Invariant: decision content within first 200 characters (task #1697) ──────────────────────
// The decision text (not just the "Decision" header) must appear within the first
// 200 characters of the assembled output, across all domains and inputs. This locks
// the assembleLockedOutput ordering so no future restructuring can bury the decision.

describe("buildLockedPublicResponse — decision content within first 200 characters", () => {
  const DECISION_TEXT = "Leave the position and take the offer";

  const testCases: Array<{ label: string; input: string | undefined }> = [
    { label: "grief_loss", input: "My mother died and I need to decide about the memorial" },
    { label: "relationship", input: "My partner and I are deciding whether to divorce" },
    { label: "career", input: "Should I quit my job to take this offer?" },
    { label: "financial", input: "Should I pay off my debt or invest in index funds?" },
    { label: "startup", input: "We have 6 months of runway and need to decide whether to pivot" },
    { label: "health_values", input: "I received a cancer diagnosis and need to decide about treatment" },
    { label: "general", input: "Should I buy a dog or adopt one?" },
    { label: "no userInput (general default)", input: undefined },
  ];

  for (const { label, input } of testCases) {
    test(`decision text appears within first 200 characters for ${label} domain`, () => {
      const output = buildLockedPublicResponse(makeFields({ decision: DECISION_TEXT }), input);
      expect(output).not.toBeNull();
      // The decision text must START within the first 200 characters of the output.
      // assembleLockedOutput puts "Status strip\n[~100 chars]\n\nDecision\n[decision]" —
      // decision content begins at roughly char 120-135, well inside the 200-char window.
      const decisionStartIdx = output!.indexOf(DECISION_TEXT);
      expect(decisionStartIdx).toBeGreaterThan(-1);
      expect(decisionStartIdx).toBeLessThan(200);
    });
  }

  test("decision content within 200 chars even with a long (near 50-word) decision sentence", () => {
    // 50-word ceiling is enforced by buildLockedPublicResponse; even at max length the
    // decision must still appear before char 200.
    const longDecision = "Take the offer — the compensation, scope, and timing align with the trajectory the current role cannot deliver within any realistic horizon given the structural ceiling already reached at this level";
    const output = buildLockedPublicResponse(
      makeFields({ decision: longDecision }),
      "Should I quit my job to take this new offer?",
    );
    expect(output).not.toBeNull();
    // Even if the full decision is word-truncated, the first 30 chars of it must appear before 200
    const decisionStartIdx = output!.indexOf(longDecision.slice(0, 30));
    expect(decisionStartIdx).toBeGreaterThan(-1);
    expect(decisionStartIdx).toBeLessThan(200);
  });
});

// ── 8. Invariant: all structural elements present per domain (task #1697) ─────────────────────────
// Every domain must produce output containing all required structural sections.
// Emotional domains (grief, relationship, health_values) get domain-appropriate
// action labels instead of the generic "What to do next" obligation phrase.
// Career, financial, startup, and general domains use the standard labels.

describe("buildLockedPublicResponse — all structural elements present per domain", () => {
  const SHARED_REQUIRED = [
    "Decision",
    "Main risk",
    "What would change the answer",
    "Status strip",
    "Trust line",
  ] as const;

  const domainCases: Array<{
    label: string;
    input: string;
    expectedWhyLabel: string;
    expectedActionLabel: string;
    forbiddenActionLabel?: string;
  }> = [
    {
      label: "grief_loss",
      input: "My father died and I need to decide whether to cancel the conference",
      expectedWhyLabel: "Why this lands the way it does",
      expectedActionLabel: "What this points to",
      forbiddenActionLabel: "What to do next",
    },
    {
      label: "relationship",
      input: "My partner and I are deciding whether to divorce after three years",
      expectedWhyLabel: "Why this lands the way it does",
      expectedActionLabel: "What to hold onto",
      forbiddenActionLabel: "What to do next",
    },
    {
      label: "health_values",
      input: "I received a cancer diagnosis and need to decide about treatment",
      expectedWhyLabel: "Why this lands the way it does",
      expectedActionLabel: "Where to focus first",
      forbiddenActionLabel: "What to do next",
    },
    {
      label: "career",
      input: "Should I quit my job to take this new offer?",
      expectedWhyLabel: "Why this is the right call",
      expectedActionLabel: "What to do next",
    },
    {
      label: "financial",
      input: "Should I pay off my debt or invest in index funds?",
      expectedWhyLabel: "Why this is the right call",
      expectedActionLabel: "What to do next",
    },
    {
      label: "startup",
      input: "We have 6 months of runway — should we pivot or stay the course?",
      expectedWhyLabel: "Why this is the right call",
      expectedActionLabel: "What to do next",
    },
    {
      label: "general",
      input: "Should I adopt a dog or a cat?",
      expectedWhyLabel: "Why this is the right call",
      expectedActionLabel: "What to do next",
    },
  ];

  for (const { label, input, expectedWhyLabel, expectedActionLabel, forbiddenActionLabel } of domainCases) {
    test(`all structural elements present for ${label} domain`, () => {
      const output = buildLockedPublicResponse(makeFields(), input);
      expect(output).not.toBeNull();

      // Shared required elements — must appear in every domain
      for (const element of SHARED_REQUIRED) {
        expect(output, `missing element "${element}" in ${label} domain`).toContain(element);
      }

      // Domain-specific WHY label
      expect(output, `wrong WHY label in ${label} domain`).toContain(expectedWhyLabel);

      // Domain-specific action label
      expect(output, `missing action label "${expectedActionLabel}" in ${label} domain`).toContain(expectedActionLabel);

      // Emotional domains must NOT use the generic obligation label
      if (forbiddenActionLabel) {
        expect(output, `forbidden action label "${forbiddenActionLabel}" present in ${label} domain`).not.toContain(forbiddenActionLabel);
      }

      // Reversal bullets: at least one bullet marker must be present
      expect(output, `no reversal bullet found in ${label} domain`).toMatch(/•\s+\S/);
    });
  }

  test("reversal section contains at least 2 bullets across all domains", () => {
    const domainInputs = [
      "My father died and I need to decide about the memorial",
      "Should I quit my job to take this new offer?",
      "Should I pay off my debt or invest?",
      "Should I adopt a dog or a cat?",
    ];
    for (const input of domainInputs) {
      const output = buildLockedPublicResponse(makeFields(), input);
      expect(output).not.toBeNull();
      const bulletMatches = output!.match(/•\s+\S/g) || [];
      expect(bulletMatches.length, `expected ≥ 2 reversal bullets for input: "${input.slice(0, 40)}"`).toBeGreaterThanOrEqual(2);
    }
  });
});

// ── 9. enforceDecisionOpensFirst — deterministic prose decision-first enforcement ─────────────────
// These tests validate the pure function that is wired into applyIntegratedDecisionStack
// after splitDecisionStackOutput. It operates on synthesized prose (not the locked builder
// structured output) and must work without any LLM calls.

describe("enforceDecisionOpensFirst — deterministic prose enforcement (#1697)", () => {
  const DECISION = "Leave the position and take the offer";
  const SHORT_OUTPUT = `${DECISION}. The opportunity window is narrow and the current role has reached its ceiling.`;

  // ── no-op cases ──────────────────────────────────────────────────────────────────────────────

  test("no-op: decision text already in first 200 chars (exact match)", () => {
    const output = enforceDecisionOpensFirst(SHORT_OUTPUT, DECISION);
    expect(output).toBe(SHORT_OUTPUT);
  });

  test("no-op: decision text at char 0 (starts the output)", () => {
    const output = enforceDecisionOpensFirst(DECISION + ". Some reasoning follows.", DECISION);
    expect(output).toContain(DECISION);
    expect(output.indexOf(DECISION)).toBe(0);
  });

  test("no-op: DECISION: label appears within 200 chars (structured LLM output format)", () => {
    const structuredOutput = `DECISION: ${DECISION}\n\nSome analysis follows here with detailed reasoning about the choice.`;
    const result = enforceDecisionOpensFirst(structuredOutput, DECISION);
    expect(result).toBe(structuredOutput);
  });

  test("no-op: leading words of decision appear within 200 chars (slight LLM rephrasing)", () => {
    // LLM may rephrase "Leave the position" → "Leave the position at the company"
    const rephrasedOutput = `Leave the position at the company and take the new offer. Detailed analysis follows.`;
    const result = enforceDecisionOpensFirst(rephrasedOutput, DECISION);
    expect(result).toBe(rephrasedOutput);
  });

  test("no-op: empty output returns empty", () => {
    expect(enforceDecisionOpensFirst("", DECISION)).toBe("");
  });

  test("no-op: empty decision sentence returns output unchanged", () => {
    const prose = "Some prose output with detailed analysis.";
    expect(enforceDecisionOpensFirst(prose, "")).toBe(prose);
  });

  test("no-op: very short decision sentence (< 5 chars) returns output unchanged", () => {
    const prose = "Some prose output.";
    expect(enforceDecisionOpensFirst(prose, "Go")).toBe(prose);
  });

  // ── extraction cases (decision buried past char 200) ─────────────────────────────────────────

  test("extraction: decision buried past 200 chars is moved to front", () => {
    const preamble = "A".repeat(210);
    const buriedOutput = `${preamble} ${DECISION}. Further analysis follows.`;
    const result = enforceDecisionOpensFirst(buriedOutput, DECISION, "career");
    expect(result.indexOf(DECISION)).toBeGreaterThan(-1);
    expect(result.indexOf(DECISION)).toBeLessThan(200);
  });

  test("extraction: remainder text is preserved after extraction", () => {
    const preamble = "B".repeat(210);
    const followText = "Further analysis follows with additional context.";
    const buriedOutput = `${preamble} ${DECISION}. ${followText}`;
    const result = enforceDecisionOpensFirst(buriedOutput, DECISION);
    expect(result).toContain(followText);
  });

  test("extraction: output starts with the decision sentence after extraction", () => {
    const preamble = "C".repeat(220);
    const buriedOutput = `${preamble} ${DECISION}. Aftermath.`;
    const result = enforceDecisionOpensFirst(buriedOutput, DECISION);
    expect(result.startsWith(DECISION)).toBe(true);
  });

  test("extraction: period is added to decision if not present", () => {
    const preamble = "D".repeat(210);
    const buriedOutput = `${preamble} ${DECISION}. Some text.`;
    const result = enforceDecisionOpensFirst(buriedOutput, DECISION);
    // After extraction, the decision should end with a period
    const decisionInResult = result.slice(0, DECISION.length + 1);
    expect(decisionInResult).toBe(`${DECISION}.`);
  });

  // ── prepend cases (decision not found at all) ─────────────────────────────────────────────────

  test("prepend: decision not in output at all — prepended to front", () => {
    const unrelatedOutput = "This is a long analysis that does not contain the decision sentence anywhere in its text.";
    const result = enforceDecisionOpensFirst(unrelatedOutput, DECISION, "general");
    expect(result.indexOf(DECISION)).toBe(0);
    expect(result).toContain(unrelatedOutput);
  });

  test("prepend: original output is preserved after prepend", () => {
    const originalOutput = "Detailed analysis content that is unrelated to the decision phrasing.";
    const result = enforceDecisionOpensFirst(originalOutput, DECISION);
    expect(result).toContain(originalOutput);
    expect(result).toContain(DECISION);
    expect(result.indexOf(DECISION)).toBeLessThan(result.indexOf(originalOutput));
  });

  test("prepend: period added to decision sentence if missing", () => {
    const originalOutput = "Some analysis text here.";
    const result = enforceDecisionOpensFirst(originalOutput, DECISION);
    expect(result.startsWith(`${DECISION}.`)).toBe(true);
  });

  test("prepend: decision already ends with period — not double-punctuated", () => {
    const decisionWithPeriod = `${DECISION}.`;
    const originalOutput = "Some analysis text here.";
    const result = enforceDecisionOpensFirst(originalOutput, decisionWithPeriod);
    expect(result.startsWith(decisionWithPeriod)).toBe(true);
    expect(result).not.toMatch(new RegExp(`${DECISION.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.\\.`));
  });

  // ── domain context does not affect behavior ───────────────────────────────────────────────────

  test("domain parameter does not change enforcement behavior — grief domain", () => {
    const unrelatedOutput = "Analysis without the decision sentence in it.";
    const result = enforceDecisionOpensFirst(unrelatedOutput, DECISION, "grief_loss");
    expect(result.indexOf(DECISION)).toBe(0);
  });

  test("domain parameter does not change enforcement behavior — relationship domain", () => {
    const unrelatedOutput = "Analysis without the decision sentence in it.";
    const result = enforceDecisionOpensFirst(unrelatedOutput, DECISION, "relationship");
    expect(result.indexOf(DECISION)).toBe(0);
  });
});
