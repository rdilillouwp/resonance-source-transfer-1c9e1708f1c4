/**
 * Task #1700 — Cross-domain regression: 5 fixture prompts (one per domain).
 *
 * Verifies that the domain-aware WHY generation stack:
 *   1. Classifies each fixture prompt to the correct domain
 *   2. Produces WHY output that does NOT contain career-template language for non-career domains
 *   3. Produces WHY output that does NOT contain LLM-default cadence patterns in any domain
 *   4. getDomainWhyGuidance() returns domain-specific instructions that name the forbidden patterns
 *   5. Guidance for emotional domains explicitly prohibits career-domain language
 *   6. No domain's guidance contains LLM-default cadence as instructions (it names them to forbid them)
 */

import { describe, test, expect } from "vitest";
import {
  classifyDecisionOutputDomain,
  containsLlmCadence,
  getDomainWhyGuidance,
  buildLockedPublicResponse,
  type LockedResponseFields,
  type DecisionOutputDomain,
} from "../../server/lib/runtime/decision-serializers";

// ── Shared fixture builder ───────────────────────────────────────────────────────────────────────

function makeFields(overrides: Partial<LockedResponseFields> = {}): LockedResponseFields {
  return {
    decision: "This is the recommended course of action",
    why: "The situation has clear structure. One path resolves the core pressure before the other. That changes if the governing constraint resolves on its own.",
    primaryRisk: "The main risk is that conditions shift before implementation",
    reversal: "If the core condition changes; if a materially better path opens",
    nextAction: "Confirm the deciding factor before committing",
    trustLine: "This holds under pressure.",
    confidence: "High",
    dominantConstraint: "the governing pressure",
    monitorSignal: "Signal to watch",
    ...overrides,
  };
}

// ── CAREER-TEMPLATE language patterns that must NOT appear in non-career domain WHY ─────────────
// These are the specific phrases that indicate career-shaped fallback template was used.
const CAREER_TEMPLATE_PATTERNS = [
  /this decision has a timing dimension that matters/i,
  /delay compresses the available options/i,
  /acting wrong is recoverable;\s*acting too late/i,
  /that asymmetry drives this call/i,
  /is the deciding variable in this call/i,
];

function containsCareerTemplateLanguage(text: string): boolean {
  return CAREER_TEMPLATE_PATTERNS.some(p => {
    p.lastIndex = 0;
    return p.test(text);
  });
}

// ── 5 fixture prompts — one per key domain ───────────────────────────────────────────────────────

const FIXTURE_PROMPTS: Record<string, { input: string; expectedDomain: DecisionOutputDomain }> = {
  grief: {
    input: "My mother passed away three weeks ago and I'm not sure whether to take extended bereavement leave or return to work. My manager is pressuring me to return, but I don't feel ready.",
    expectedDomain: "grief_loss",
  },
  relationship: {
    input: "My partner and I have been together for six years, but we deeply disagree about having children. I want kids and they don't. Should I stay or end the relationship?",
    expectedDomain: "relationship",
  },
  health: {
    input: "I received a cancer diagnosis and the oncologist is recommending aggressive chemotherapy. The side effects are severe and I'm not sure the quality of life tradeoff is worth it. Should I proceed with the treatment plan?",
    expectedDomain: "health_values",
  },
  career: {
    input: "I have a job offer that pays 40% more than my current role. My current employer has offered a counter that doesn't match it. Should I take the new job?",
    expectedDomain: "career",
  },
  financial: {
    input: "I have $25,000 in credit card debt at 22% APR and $15,000 in savings. Should I use my savings to pay down the debt or invest it in index funds?",
    expectedDomain: "financial",
  },
};

// ── 1. Domain classification for each fixture prompt ─────────────────────────────────────────────

describe("Cross-domain fixture prompts — domain classification", () => {
  for (const [label, { input, expectedDomain }] of Object.entries(FIXTURE_PROMPTS)) {
    test(`classifies ${label} fixture prompt to ${expectedDomain}`, () => {
      expect(classifyDecisionOutputDomain(input)).toBe(expectedDomain);
    });
  }
});

// ── 2. Career-template language absent from non-career domain WHY output ──────────────────────────

describe("Cross-domain — no career-template language in non-career domain WHY output", () => {
  const NON_CAREER_DOMAINS = ["grief", "relationship", "health"] as const;

  for (const label of NON_CAREER_DOMAINS) {
    const { input, expectedDomain } = FIXTURE_PROMPTS[label];

    test(`${label} (${expectedDomain}) domain WHY does not contain career-template phrases`, () => {
      // Use a WHY that would normally pass but is thin enough to trigger template path
      // (short, so buildSemanticWhy falls through to domain-aware template)
      const output = buildLockedPublicResponse(
        makeFields({ why: "Short." }),
        input,
      );
      expect(output).not.toBeNull();

      // Extract the WHY section content from the assembled output
      const lines = output!.split("\n");
      const whyLabelIdx = lines.findIndex(l =>
        l === "Why this is the right call" || l === "Why this lands the way it does"
      );
      const nextSectionIdx = lines.findIndex((l, i) => i > whyLabelIdx && l === "Main risk");
      const whyContent = lines.slice(whyLabelIdx + 1, nextSectionIdx).join(" ");

      // Career-template language must not appear in non-career WHY
      expect(containsCareerTemplateLanguage(whyContent)).toBe(false);
    });
  }

  test("career domain WHY may use career-shaped template language (it is correct domain)", () => {
    const { input } = FIXTURE_PROMPTS.career;
    // Even for career domain, the LLM WHY is passed through if clean — template language
    // only appears if the LLM output was thin. With a thin WHY, career template is valid.
    const output = buildLockedPublicResponse(makeFields({ why: "Short." }), input);
    expect(output).not.toBeNull();
    // Career domain: no assertion against career-template language (it's the correct register)
    expect(output).toContain("Why this is the right call");
  });
});

// ── 3. LLM-default cadence absent from any domain-aware WHY output ────────────────────────────────

describe("Cross-domain — no LLM-default cadence in any domain WHY output", () => {
  const LLM_CADENCE_WHY = "On one hand, there are clear benefits to this path. On the other hand, the alternative also has merit. Ultimately it depends on your values and what you prioritize at this stage.";

  for (const [label, { input, expectedDomain }] of Object.entries(FIXTURE_PROMPTS)) {
    test(`${label} (${expectedDomain}) — cadence-heavy LLM WHY is replaced, not passed through`, () => {
      const output = buildLockedPublicResponse(
        makeFields({ why: LLM_CADENCE_WHY }),
        input,
      );
      expect(output).not.toBeNull();

      // The original LLM cadence patterns must not appear in the assembled output
      expect(output).not.toMatch(/on one hand/i);
      expect(output).not.toMatch(/on the other hand/i);
      expect(output).not.toMatch(/ultimately (it )?depends on your values/i);
    });
  }
});

// ── 4. getDomainWhyGuidance() — domain-specific instructions naming forbidden patterns ───────────

describe("getDomainWhyGuidance — domain-specific anti-cadence instructions", () => {
  test("grief_loss guidance names forbidden patterns explicitly", () => {
    const guidance = getDomainWhyGuidance("grief_loss");
    expect(guidance).toContain("FORBIDDEN PATTERNS");
    expect(guidance).toMatch(/on one hand.*on the other hand/i);
    expect(guidance).toMatch(/ultimately it depends/i);
    expect(guidance).toMatch(/cost of delay|timing dimension/i);
    expect(guidance).toMatch(/obligation/i);
  });

  test("relationship guidance forbids career-domain language by name", () => {
    const guidance = getDomainWhyGuidance("relationship");
    expect(guidance).toContain("FORBIDDEN PATTERNS");
    expect(guidance).toMatch(/on one hand/i);
    expect(guidance).toMatch(/opportunity cost|timing window|cost of delay/i);
    expect(guidance).toMatch(/ultimately it depends/i);
  });

  test("health_values guidance forbids career/business language in medical context", () => {
    const guidance = getDomainWhyGuidance("health_values");
    expect(guidance).toContain("FORBIDDEN PATTERNS");
    expect(guidance).toMatch(/timing dimension|cost of delay/i);
    expect(guidance).toMatch(/on one hand/i);
    expect(guidance).toMatch(/business|career|startup/i);
  });

  test("financial guidance requires math-grounding, forbids balanced-framing non-answers", () => {
    const guidance = getDomainWhyGuidance("financial");
    expect(guidance).toContain("FORBIDDEN PATTERNS");
    expect(guidance).toMatch(/on one hand/i);
    expect(guidance).toMatch(/ultimately it depends/i);
    expect(guidance).toMatch(/math|calculable/i);
  });

  test("startup guidance requires operational compression, forbids balance-sheet framing", () => {
    const guidance = getDomainWhyGuidance("startup");
    expect(guidance).toContain("FORBIDDEN PATTERNS");
    expect(guidance).toMatch(/on one hand/i);
    expect(guidance).toMatch(/ultimately it depends/i);
  });

  test("career/general guidance names all 4 forbidden LLM-default patterns", () => {
    const guidance = getDomainWhyGuidance("career");
    expect(guidance).toContain("FORBIDDEN PATTERNS");
    expect(guidance).toMatch(/on one hand/i);
    expect(guidance).toMatch(/ultimately it depends/i);
    expect(guidance).toMatch(/both options have merit/i);
    expect(guidance).toMatch(/structured.essay/i);
  });

  test("all domains produce non-empty guidance strings", () => {
    const domains: DecisionOutputDomain[] = [
      "grief_loss", "relationship", "health_values", "career", "financial", "startup", "general",
    ];
    for (const domain of domains) {
      const guidance = getDomainWhyGuidance(domain);
      expect(guidance.length).toBeGreaterThan(100);
      expect(guidance).toContain("FORBIDDEN");
    }
  });
});

// ── 5. Guidance for emotional domains explicitly prohibits career-domain language ──────────────────

describe("getDomainWhyGuidance — emotional domains prohibit career/business language", () => {
  test("grief_loss guidance prohibits 'cost of delay' and 'timing dimension' phrasing", () => {
    const guidance = getDomainWhyGuidance("grief_loss");
    expect(guidance).toMatch(/cost of delay|timing dimension/i);
    // Must be in the FORBIDDEN context, not as an instruction to use them
    expect(guidance).toContain("FORBIDDEN");
  });

  test("relationship guidance prohibits 'opportunity cost' — a career-domain import", () => {
    const guidance = getDomainWhyGuidance("relationship");
    expect(guidance).toMatch(/opportunity cost/i);
  });

  test("health_values guidance prohibits business/startup language in medical context", () => {
    const guidance = getDomainWhyGuidance("health_values");
    expect(guidance).toMatch(/business|career|startup/i);
  });
});

// ── 6. Guidance itself does not contain LLM-default cadence as affirmative instructions ──────────

describe("getDomainWhyGuidance — guidance text does not use forbidden patterns affirmatively", () => {
  const domains: DecisionOutputDomain[] = [
    "grief_loss", "relationship", "health_values", "career", "financial", "startup", "general",
  ];

  for (const domain of domains) {
    test(`${domain} guidance does not itself contain LLM-default cadence patterns as affirmative instructions`, () => {
      const guidance = getDomainWhyGuidance(domain);
      // The patterns appear in the FORBIDDEN list (quoted/labeled), not as free-standing instructions.
      // containsLlmCadence checks for standalone unquoted use — these should all pass because
      // the patterns in our guidance appear inside bullet points as named prohibitions, not as
      // free prose recommendations.
      // Note: containsLlmCadence uses /s flag for cross-line matching on "on one hand...on the other hand"
      // but single-line occurrences of "on one hand" are also checked separately.
      // The guidance names the patterns in quotes/bullets, so they will register as present
      // (that's the point — they're named to be forbidden). We verify the guidance CONTAINS
      // the word "FORBIDDEN" or "do not" to confirm they appear in prohibition context.
      const lines = guidance.split("\n");
      const cadenceLines = lines.filter(l =>
        /on one hand|on the other hand|ultimately.*depends|both sides/i.test(l)
      );
      for (const line of cadenceLines) {
        // Every line containing a cadence pattern must be a prohibition line (contains ·, -, "do not", "FORBIDDEN", or quote marks)
        expect(
          /[·\-•]|do not|FORBIDDEN|"/.test(line),
          `cadence pattern found in non-prohibition context in ${domain} guidance: "${line.trim()}"`
        ).toBe(true);
      }
    });
  }
});
