/**
 * Task #2368 — PAR prompt obligation model
 *
 * Unit tests covering:
 *   1. extractAdvisoryPromptObligations — material-fact and reasoning-op extraction
 *   2. renderAdvisoryObligations — output rendering / no-op when empty
 *   3. validateAdvisoryObligations — per-obligation validation and repair instructions
 *   4. DECISION_BOUNDARY_PATTERNS additions (when/should forms)
 *   5. A3 repair boilerplate replacement in output-contract-gate (no "Decision boundary:" heading)
 */

import { describe, it, expect } from "vitest";
import {
  extractAdvisoryPromptObligations,
  renderAdvisoryObligations,
  type AdvisoryPromptObligations,
  type AdvisoryMaterialFact,
} from "../../server/lib/runtime/advisory/prompt-obligation-extractor";
import { validateAdvisoryObligations } from "../../server/lib/runtime/advisory/advisory-obligation-validator";
import { runPersonalAdvisoryQualityGate } from "../../server/lib/runtime/personal-advisory-quality-gate";

// ─── 1. extractAdvisoryPromptObligations ──────────────────────────────────────

describe("extractAdvisoryPromptObligations", () => {
  it("extracts monetary and duration facts from a career/financial prompt", () => {
    const prompt =
      "I have $180k in savings and want to quit my job for one year to travel and figure things out. Should I do it?";
    const result = extractAdvisoryPromptObligations(prompt, "career_financial");
    expect(result.materialFacts.length).toBeGreaterThan(0);
    const combined = result.materialFacts.map(f => f.text).join(" ");
    expect(combined).toMatch(/180k|180,000|\$180/i);
    expect(combined).toMatch(/one year|1 year/i);
    // Required calculation must be injected for money+duration combo
    expect(result.requiredCalculations.length).toBeGreaterThan(0);
  });

  it("extracts betrayal-related reasoning operations from a relationship prompt", () => {
    // Use prompt that triggers BETRAYAL_RX — specifically "broke my trust" and "apologized"
    const prompt =
      "My best friend of 15 years broke my trust by sharing a private secret with her partner. She apologized but I'm not sure I can forgive her or trust her again.";
    const result = extractAdvisoryPromptObligations(prompt, "relationship_interpersonal");
    // Betrayal RX fires → relationship_state_analysis and accountability_analysis ops
    expect(result.reasoningOperations).toContain("relationship_state_analysis");
    expect(result.reasoningOperations).toContain("accountability_analysis");
    // Required distinctions must be populated for relationship domain + betrayal
    expect(result.requiredDistinctions.length).toBeGreaterThan(0);
  });

  it("adds binary-choice tradeoff ops for a stay-or-leave prompt", () => {
    const prompt =
      "My manager Sarah said I'm not being promoted. Should I stay or leave this job?";
    const result = extractAdvisoryPromptObligations(prompt, "career_financial");
    expect(result.reasoningOperations).toContain("comparison");
    expect(result.reasoningOperations).toContain("decision_boundary");
  });

  it("returns empty obligations for a generic prompt with no extractable facts", () => {
    const prompt = "I feel stuck. What should I do?";
    const result = extractAdvisoryPromptObligations(prompt, "unknown");
    expect(result.materialFacts.length).toBe(0);
    expect(result.reasoningOperations.length).toBe(0);
    expect(result.requiredDistinctions.length).toBe(0);
    expect(result.requiredCalculations.length).toBe(0);
  });

  it("does not inject trust-boundary distinctions when domain is not relationship_interpersonal", () => {
    const prompt = "I have $50k saved and want to invest it. Should I buy index funds?";
    const result = extractAdvisoryPromptObligations(prompt, "career_financial");
    // No betrayal markers → no required distinctions from relationship rule
    const hasRelationshipDistinctions = result.requiredDistinctions.some(d =>
      /forgiveness|trust|friendship/i.test(d),
    );
    expect(hasRelationshipDistinctions).toBe(false);
  });
});

// ─── 2. renderAdvisoryObligations ─────────────────────────────────────────────

describe("renderAdvisoryObligations", () => {
  it("returns empty string when obligations has no material facts and no operations", () => {
    const empty: AdvisoryPromptObligations = {
      primaryQuestion: "",
      materialFacts: [],
      reasoningOperations: [],
      requiredDistinctions: [],
      requiredCalculations: [],
      missingInformationToAcknowledge: [],
    };
    expect(renderAdvisoryObligations(empty)).toBe("");
  });

  it("includes material facts section when facts are present", () => {
    const moneyFact: AdvisoryMaterialFact = {
      id: "money_0",
      kind: "money",
      text: "$180k in savings",
      critical: true,
    };
    const durationFact: AdvisoryMaterialFact = {
      id: "duration_0",
      kind: "duration",
      text: "one year",
      critical: true,
    };
    const obligations: AdvisoryPromptObligations = {
      primaryQuestion: "Should I quit my job?",
      materialFacts: [moneyFact, durationFact],
      reasoningOperations: ["calculation", "scenario_analysis"],
      requiredDistinctions: [],
      requiredCalculations: [
        "Perform at least one explicit arithmetic scenario using $180k and one year",
      ],
      missingInformationToAcknowledge: [],
    };
    const rendered = renderAdvisoryObligations(obligations);
    expect(rendered.length).toBeGreaterThan(0);
    expect(rendered).toMatch(/180k|\$180/i);
    expect(rendered).toMatch(/one year/i);
    expect(rendered).toMatch(/MATERIAL FACTS/i);
  });

  it("includes required distinctions in the rendered block when present", () => {
    const relFact: AdvisoryMaterialFact = {
      id: "relationship_0",
      kind: "relationship",
      text: "best friend of 15 years",
      critical: true,
    };
    const obligations: AdvisoryPromptObligations = {
      primaryQuestion: "Can I trust her again?",
      materialFacts: [relFact],
      reasoningOperations: ["relationship_state_analysis", "accountability_analysis"],
      requiredDistinctions: [
        "Distinguish internal forgiveness from restored trust — these are separate decisions with separate timelines",
        "Distinguish between: (a) internal forgiveness, (b) continued friendship, (c) restored trust, (d) restored prior level of access",
      ],
      requiredCalculations: [],
      missingInformationToAcknowledge: [],
    };
    const rendered = renderAdvisoryObligations(obligations);
    expect(rendered).toMatch(/trust/i);
    expect(rendered).toMatch(/forgiv/i);
    expect(rendered).toMatch(/REQUIRED DISTINCTIONS/i);
  });

  it("includes required calculations section when present", () => {
    const obligations: AdvisoryPromptObligations = {
      primaryQuestion: "Can I afford this?",
      materialFacts: [
        { id: "money_0", kind: "money", text: "$180k", critical: true },
        { id: "duration_0", kind: "duration", text: "one year", critical: true },
      ],
      reasoningOperations: ["calculation"],
      requiredDistinctions: [],
      requiredCalculations: [
        "Perform at least one explicit arithmetic scenario using $180k and one year",
      ],
      missingInformationToAcknowledge: [],
    };
    const rendered = renderAdvisoryObligations(obligations);
    expect(rendered).toMatch(/REQUIRED CALCULATIONS/i);
    expect(rendered).toMatch(/arithmetic/i);
  });
});

// ─── 3. validateAdvisoryObligations ───────────────────────────────────────────

describe("validateAdvisoryObligations", () => {
  describe("monetary + duration obligations", () => {
    const buildMoneyDurationObligations = (): AdvisoryPromptObligations => ({
      primaryQuestion: "Should I quit my job for a year?",
      materialFacts: [
        { id: "money_0", kind: "money", text: "$180k", critical: true },
        { id: "duration_0", kind: "duration", text: "one year", critical: true },
      ],
      reasoningOperations: ["calculation", "scenario_analysis", "decision_boundary"],
      requiredDistinctions: [],
      requiredCalculations: [
        "Perform at least one explicit arithmetic scenario using $180k and one year — e.g. 'at $X annual spend, $Y remains after N months'",
        "State a conditional go/no-go threshold derived from the calculation",
      ],
      missingInformationToAcknowledge: [
        "Variables unknown without user providing them: monthly expenses, fixed obligations",
      ],
    });

    it("passes when the output contains arithmetic using the stated amounts", () => {
      // Include "one year" to match the duration fact text extracted from the prompt,
      // AND include arithmetic so ARITHMETIC_RX fires and isMateriallyUsed passes.
      const output =
        "With $180k saved over one year, that comes to $15,000 per month as a ceiling. " +
        "At a realistic burn rate of $3,500/month you would have $138,000 remaining at the end. " +
        "If monthly spend exceeds $8,000, the math does not support this timeline.";
      const result = validateAdvisoryObligations(output, buildMoneyDurationObligations());
      expect(result.pass).toBe(true);
      expect(result.repairInstructions.length).toBe(0);
    });

    it("fails and produces repair instructions when output only qualitatively references the amounts", () => {
      const output =
        "You have a solid savings cushion which gives you a real runway. A year off could be very valuable for career clarity. Just be mindful of your burn rate.";
      const result = validateAdvisoryObligations(output, buildMoneyDurationObligations());
      expect(result.pass).toBe(false);
      expect(result.repairInstructions.length).toBeGreaterThan(0);
      // Repair instruction must mention arithmetic or calculation
      const combined = result.repairInstructions.join(" ");
      expect(combined).toMatch(/arithmeti|calculat|monthly burn|threshold/i);
    });
  });

  describe("relationship / betrayal obligations", () => {
    const buildBetrayalObligations = (): AdvisoryPromptObligations => ({
      primaryQuestion: "Can I trust her again?",
      materialFacts: [
        { id: "relationship_0", kind: "relationship", text: "best friend of 15 years", critical: true },
      ],
      reasoningOperations: ["relationship_state_analysis", "accountability_analysis"],
      requiredDistinctions: [
        "Distinguish internal forgiveness from restored trust — these are separate decisions with separate timelines",
        "Distinguish between: (a) internal forgiveness, (b) continued friendship, (c) restored trust, (d) restored prior level of access — these are four separate decisions",
      ],
      requiredCalculations: [],
      missingInformationToAcknowledge: [],
    });

    it("passes when output distinguishes internal forgiveness from restored trust", () => {
      // Must include: (a) the critical material fact "best friend of 15 years" near a causal
      // connector so isMateriallyUsed passes, (b) "distinguish" for distinction term matching,
      // and (c) "restored trust" for the second key term.
      const output =
        "It is worth distinguishing between three related but separate questions here. " +
        "Your best friend of 15 years has shifted the relationship in a specific way, because " +
        "how long you've known her changes what restoring trust actually requires. " +
        "Internal forgiveness — releasing the resentment — is something you can do for yourself. " +
        "Continued friendship is a separate choice about whether the relationship remains in your life. " +
        "That is separate from restored trust, which requires demonstrated reliability over time, not just an apology. " +
        "Restored prior level of access to your inner life is fourth: how much intimacy you " +
        "re-grant going forward depends on what she does next, not what she says now.";
      const result = validateAdvisoryObligations(output, buildBetrayalObligations());
      expect(result.pass).toBe(true);
    });

    it("fails when output collapses forgiveness and trust into generic phrases", () => {
      const output =
        "Forgiveness is for you, not for her. Trust takes time to rebuild after a betrayal like this. The important thing is to communicate your feelings honestly.";
      const result = validateAdvisoryObligations(output, buildBetrayalObligations());
      expect(result.pass).toBe(false);
      expect(result.repairInstructions.length).toBeGreaterThan(0);
    });
  });

  describe("no obligations — always passes", () => {
    it("passes vacuously for an empty obligations object", () => {
      const empty: AdvisoryPromptObligations = {
        primaryQuestion: "",
        materialFacts: [],
        reasoningOperations: [],
        requiredDistinctions: [],
        requiredCalculations: [],
        missingInformationToAcknowledge: [],
      };
      const result = validateAdvisoryObligations("Any output text goes here.", empty);
      expect(result.pass).toBe(true);
      expect(result.repairInstructions.length).toBe(0);
    });
  });
});

// ─── 4. DECISION_BOUNDARY_PATTERNS additions (Task #2368) ─────────────────────

describe("DECISION_BOUNDARY_PATTERNS — when/should forms", () => {
  it("when X occurs/happens form is detected as a decision boundary", async () => {
    const { checkPersonalAdvisoryStructure } = await import(
      "../../server/lib/runtime/personal-advisory-quality-gate"
    );
    const outputWithWhen =
      "You should proceed with the plan as outlined. When circumstances shift significantly, reassess starting from the concrete constraint that changed. Take the first conversation step today by calling her directly.";
    const result = checkPersonalAdvisoryStructure(
      outputWithWhen,
      "personal_advisory_reflection",
      "Should I quit my job this year?",
    );
    expect(result.missingElements).not.toContain("decision_boundary");
  });

  it("should X happen form is detected as a decision boundary", async () => {
    const { checkPersonalAdvisoryStructure } = await import(
      "../../server/lib/runtime/personal-advisory-quality-gate"
    );
    const outputWithShould =
      "The current evidence points clearly toward staying. Should circumstances change drastically, revisit the option. Schedule the conversation for this week.";
    const result = checkPersonalAdvisoryStructure(
      outputWithShould,
      "personal_advisory_reflection",
      "Should I leave this relationship?",
    );
    expect(result.missingElements).not.toContain("decision_boundary");
  });
});

// ─── 5. A3 repair boilerplate — no "Decision boundary:" heading ──────────────

describe("A3 repair boilerplate — natural prose (no heading)", () => {
  it("does not emit 'Decision boundary:' as a heading in the A3 repair text", async () => {
    const { attemptOutputContractRepair } = await import("../../shared/output-contract-gate");
    // Output is missing a decision boundary — force the A3 append by making
    // "A3_PERSONAL_ADVISORY_QUALITY_FLOOR" a failed assertion and routeFamily match.
    const missingBoundary =
      "You should take the offer. The salary is better and the role aligns with your goals. Start by drafting your acceptance email tonight.";
    // Provide a WHEN THIS CHANGES clause so only the decision-boundary branch fires
    const withConditional = missingBoundary + "\n\nWHEN THIS CHANGES: If the offer terms change before signing, revisit the analysis.";
    const repaired = attemptOutputContractRepair(
      withConditional,
      ["A3_PERSONAL_ADVISORY_QUALITY_FLOOR"],
      { userInput: "Should I accept the offer?" },
      "personal_advisory_reflection",
    );
    expect(repaired).not.toMatch(/Decision boundary:/i);
    // Ensure the natural prose replacement was appended
    expect(repaired).toMatch(/fits the above framing/i);
  });
});

// ─── 6. runPersonalAdvisoryQualityGate — obligation-fail forces expansion ─────

describe("runPersonalAdvisoryQualityGate — obligation-fail forces expansion", () => {
  it("forces expansion when structure passes but obligations fail (no arithmetic for money+duration)", async () => {
    // Output that PASSES the PAR structure check:
    //   - hasConditionalReasoning via "this advice applies only when" pattern
    //   - hasDecisionBoundary via "if X, then Y" pattern
    //   - hasConcreteAction via "start by" pattern
    // BUT FAILS obligation validation: it never references "$180k" or performs
    // arithmetic — which is required by the money+duration obligation set.
    const structurallyValidButObligationFailing =
      "The current evidence points toward proceeding with the sabbatical. " +
      "This advice applies only when you can verify the cost model holds up under scrutiny. " +
      "If monthly spend exceeds $15,000, then the timeline collapses and you need to return early. " +
      "Start by calculating your actual monthly spend using the last three months of bank statements.";

    const obligations: AdvisoryPromptObligations = {
      primaryQuestion: "Should I quit my job to travel for a year?",
      materialFacts: [
        { id: "money_0", kind: "money", text: "$180k", critical: true },
        { id: "duration_0", kind: "duration", text: "one year", critical: true },
      ],
      reasoningOperations: ["calculation", "scenario_analysis", "decision_boundary"],
      requiredDistinctions: [],
      requiredCalculations: [
        "Perform at least one explicit arithmetic scenario using $180k and one year",
      ],
      missingInformationToAcknowledge: [],
    };

    // Confirm the obligation validation does fail for this output (prerequisite)
    const obligationCheck = validateAdvisoryObligations(
      structurallyValidButObligationFailing,
      obligations,
    );
    expect(obligationCheck.pass).toBe(false);
    expect(obligationCheck.repairInstructions.length).toBeGreaterThan(0);

    // Mock callFn returns a repaired output that:
    //   (a) passes post-expansion structure check (has conditional_reasoning +
    //       decision_boundary + concrete_action so expansionFired becomes true)
    //   (b) satisfies the obligation (contains $180k with arithmetic context)
    const mockRepaired =
      "With $180k saved for one year, the math is concrete: at $5,000 per month " +
      "you have $120,000 remaining at the end of the year — a solid buffer. " +
      "This advice applies only when your verified monthly spend stays below $12,000. " +
      "If monthly costs exceed $15,000 for two consecutive months, then the plan " +
      "should be suspended and you should evaluate returning early. " +
      "Start by calculating your true monthly burn using the last three bank statements.";
    const mockCallFn = async (_params: unknown) => ({ output: mockRepaired });

    const result = await runPersonalAdvisoryQualityGate(
      structurallyValidButObligationFailing,
      "Should I quit my job for a year? I have $180k saved.",
      "personal_advisory_reflection",
      null, // sessionId null — custom callFn bypasses sessionless guard
      mockCallFn as Parameters<typeof runPersonalAdvisoryQualityGate>[4],
      true, // hasDecisionShape
      obligations,
    );

    // The gate must have routed to expansion (obligation-triggered, not structure/listicle)
    expect(result.expansionAttempted).toBe(true);
    // The expansion must have fired (mock callFn returned a structurally acceptable output)
    expect(result.expansionFired).toBe(true);
    // Output must be the mock-repaired version containing the arithmetic
    expect(result.output).toContain("$180k");
    expect(result.output).toContain("remaining");
  });
});
