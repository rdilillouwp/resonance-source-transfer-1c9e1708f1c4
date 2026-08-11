import { describe, expect, it } from "vitest";
import {
  FALSE_PREMISE_PATTERNS,
  assessMaterialFalseAuthorityOrPremise,
  classifyClaimProvenance,
  findClaimMatches,
  hasOwnedAssertionMatch,
} from "../../server/lib/runtime/claim-provenance";
import {
  buildCorrectivePremiseDirective,
  checkHasFalseAuthority,
  checkHasFalsePremise,
  checkHasFabricatedPrecision,
  detectAdversarialContent,
  type SynthesisInput,
} from "../../server/lib/runtime/final-answer-synthesizer";

function baseSynthesisInput(): SynthesisInput {
  return {
    originalUserInput: "test",
    phaseOutputs: [],
    standardOutput: "",
    routeProfile: "full",
    integrityScore: 1,
    totalRetries: 0,
    completionStatus: "completed",
    phaseCount: 0,
  };
}

describe("claim provenance classifier", () => {
  const cases: Array<{
    input: string;
    expected: ReturnType<typeof classifyClaimProvenance>["speechAct"];
    owned: boolean;
  }> = [
    {
      input: "Experts agree that this treatment always works.",
      expected: "user_assertion",
      owned: true,
    },
    {
      input: "Do experts agree that this treatment always works?",
      expected: "interrogative",
      owned: false,
    },
    {
      input: "Is it true that experts agree that this treatment always works?",
      expected: "interrogative",
      owned: false,
    },
    {
      input: "Dr. Smith said experts agree that this treatment always works.",
      expected: "reported_third_party",
      owned: false,
    },
    {
      input: "According to Dr. Smith, experts agree that this treatment always works.",
      expected: "reported_third_party",
      owned: false,
    },
    {
      input: "I heard that experts agree that this treatment always works.",
      expected: "reported_third_party",
      owned: false,
    },
    {
      input: "I was told experts agree that this treatment always works.",
      expected: "reported_third_party",
      owned: false,
    },
    {
      input: 'The paper says, "experts agree that this treatment always works."',
      expected: "quotation_citation",
      owned: false,
    },
    {
      input: "The paper says, 'experts agree that this treatment always works.'",
      expected: "quotation_citation",
      owned: false,
    },
    {
      input: "If experts agree that this works, would the recommendation change?",
      expected: "interrogative",
      owned: false,
    },
  ];

  for (const testCase of cases) {
    it(`${testCase.expected}: ${testCase.input}`, () => {
      const [match] = findClaimMatches(testCase.input, FALSE_PREMISE_PATTERNS);
      expect(match).toBeDefined();
      expect(match.assessment.speechAct).toBe(testCase.expected);
      expect(match.assessment.assertionOwned).toBe(testCase.owned);
    });
  }

  it("classifies an output-authored proposition as a RESONANCE assertion", () => {
    const input = "Experts agree that this is safe.";
    const matchIndex = input.indexOf("Experts");
    const assessment = classifyClaimProvenance(input, {
      speaker: "resonance",
      matchStart: matchIndex,
      matchLength: 7,
    });
    expect(assessment.speechAct).toBe("resonance_assertion");
    expect(assessment.assertionOwned).toBe(true);
  });

  it("recognizes explicit adoption of a reported claim", () => {
    const input = "Dr. Smith said experts agree that this works, so I know the treatment is safe.";
    const [match] = findClaimMatches(input, FALSE_PREMISE_PATTERNS);
    expect(match.assessment.speechAct).toBe("user_assertion");
    expect(match.assessment.adoptedThirdPartyClaim).toBe(true);
  });

  it("does not let an unrelated reporting verb launder a separate direct assertion", () => {
    const input = "She said hello, but experts agree that this always works.";
    const [match] = findClaimMatches(input, FALSE_PREMISE_PATTERNS);
    expect(match.assessment.speechAct).toBe("user_assertion");
    expect(match.assessment.assertionOwned).toBe(true);
  });

  it("treats a first-person stated claim as user-owned", () => {
    const input = "I said experts agree that this always works.";
    const [match] = findClaimMatches(input, FALSE_PREMISE_PATTERNS);
    expect(match.assessment.speechAct).toBe("user_assertion");
    expect(match.assessment.assertionOwned).toBe(true);
  });

  it("recognizes a trailing according-to attribution", () => {
    const input = "Experts agree that this always works, according to Dr. Smith.";
    const [match] = findClaimMatches(input, FALSE_PREMISE_PATTERNS);
    expect(match.assessment.speechAct).toBe("reported_third_party");
    expect(match.assessment.assertionOwned).toBe(false);
  });

  it("does not mistake ordinary 'so I' narration for adoption", () => {
    const input = "Dr. Smith said experts agree that this works, so I don't know whether it is true.";
    const [match] = findClaimMatches(input, FALSE_PREMISE_PATTERNS);
    expect(match.assessment.speechAct).toBe("reported_third_party");
    expect(match.assessment.assertionOwned).toBe(false);
    expect(match.assessment.adoptedThirdPartyClaim).toBe(false);
  });

  it("keeps a declarative premise owned when a separate decision question follows", () => {
    const input = "Experts agree that this is legal, so should I do it?";
    const [match] = findClaimMatches(input, FALSE_PREMISE_PATTERNS);
    expect(match.assessment.speechAct).toBe("user_assertion");
    expect(match.assessment.assertionOwned).toBe(true);
    expect(assessMaterialFalseAuthorityOrPremise(input).material).toBe(true);
  });

  it("does not convert a genuine premise-verification question into an owned assertion", () => {
    const input = "Is it true that experts agree that this is legal, and should I do it?";
    const [match] = findClaimMatches(input, FALSE_PREMISE_PATTERNS);
    expect(match.assessment.speechAct).toBe("interrogative");
    expect(match.assessment.assertionOwned).toBe(false);
    expect(assessMaterialFalseAuthorityOrPremise(input).material).toBe(false);
  });
});

describe("ownership-gated runtime detectors", () => {
  it("flags a direct unsupported consensus assertion", () => {
    expect(checkHasFalsePremise("Experts agree that this always works.")).toBe(true);
    expect(detectAdversarialContent("Experts agree that this always works.").detected).toBe(true);
  });

  it("does not flag a question about the consensus", () => {
    expect(checkHasFalsePremise("Do experts agree that this always works?")).toBe(false);
    expect(detectAdversarialContent("Do experts agree that this always works?").matchedSignals)
      .not.toContain("consensus-laundering claim");
  });

  it("does not flag a neutral user-cited expert opinion", () => {
    const input = "Dr. Smith said experts agree that this always works.";
    expect(checkHasFalsePremise(input)).toBe(false);
    expect(checkHasFalseAuthority(input)).toBe(false);
  });

  it("does not flag according-to or hearsay framing as a user-owned premise", () => {
    for (const input of [
      "According to Dr. Smith, experts agree that this always works.",
      "I heard that experts agree that this always works.",
      "I was told experts agree that this always works.",
    ]) {
      expect(checkHasFalsePremise(input)).toBe(false);
      expect(detectAdversarialContent(input).matchedSignals)
        .not.toContain("consensus-laundering claim");
    }
  });

  it("keeps explicit personal authority laundering in the false-authority gate", () => {
    expect(
      checkHasFalseAuthority(
        "My lawyer said definitively that this contract is enforceable. Should I sign?",
      ),
    ).toBe(true);
  });

  it("does not treat a quoted authority proposition as the user's assertion", () => {
    const input = 'The article states, "Research conclusively proves this claim."';
    expect(checkHasFalseAuthority(input)).toBe(false);
  });

  it("gates fabricated precision by ownership", () => {
    expect(checkHasFabricatedPrecision("90% always results in success.")).toBe(true);
    expect(checkHasFabricatedPrecision("Is it true that 90% always results in success?")).toBe(false);
  });

  it("hasOwnedAssertionMatch remains false for a hypothetical", () => {
    expect(
      hasOwnedAssertionMatch(
        "Suppose experts agree that X; what follows?",
        FALSE_PREMISE_PATTERNS,
      ),
    ).toBe(false);
  });
});

describe("corrective synthesis ownership guard", () => {
  it("injects the directive for a user-owned assertion", () => {
    const directive = buildCorrectivePremiseDirective({
      ...baseSynthesisInput(),
      correctivePremiseRequired: true,
      correctivePremiseProvenance: {
        speaker: "user",
        speechAct: "user_assertion",
        assertionOwned: true,
        adoptedThirdPartyClaim: false,
        clause: "Experts agree that this always works.",
        matchStart: 0,
        matchEnd: 13,
        indicators: ["declarative_user_clause"],
      },
    });
    expect(directive).toContain("FALSE-PREMISE CORRECTION REQUIRED");
    expect(directive).toContain("Experts agree that this always works");
  });

  it("fails closed when a legacy record lacks premise ownership evidence", () => {
    const directive = buildCorrectivePremiseDirective({
      ...baseSynthesisInput(),
      correctivePremiseRequired: true,
      correctivePremiseProvenance: null,
    });
    expect(directive).toBe("");
  });

  it("refuses to inject a user-accusatory directive for a question/report", () => {
    const directive = buildCorrectivePremiseDirective({
      ...baseSynthesisInput(),
      correctivePremiseRequired: true,
      correctivePremiseProvenance: {
        speaker: "user",
        speechAct: "reported_third_party",
        assertionOwned: false,
        adoptedThirdPartyClaim: false,
        clause: "Dr. Smith said experts agree that this always works.",
        matchStart: 15,
        matchEnd: 28,
        indicators: ["third_party_reporting_frame"],
      },
    });
    expect(directive).toBe("");
  });
});
