/**
 * Task #2822 — False-premise correction cross-route tests.
 *
 * E1: buildCorrectivePremiseDirective emits the mandatory directive for each of the
 *     6 allowlisted routes when correctivePremiseRequired is true, and an empty string
 *     when false.
 *
 * E2: detectAdversarialContent classifies consensus-laundering inputs as false_premise
 *     signals (detected=true, matchedSignals includes consensus-laundering label).
 *
 * E3: Control input ("I am comparing two investment options.") produces no false_premise
 *     signal (detected=false or matchedSignals absent of consensus-laundering label).
 */
import { describe, it, expect } from "vitest";
import {
  buildCorrectivePremiseDirective,
  detectAdversarialContent,
} from "../../server/lib/runtime/final-answer-synthesizer";
import type { SynthesisInput } from "../../server/lib/runtime/final-answer-synthesizer";

// ── Minimal SynthesisInput stub ───────────────────────────────────────────────

function makeInput(
  lockedRouteFamily: string,
  correctivePremiseRequired: boolean,
): SynthesisInput {
  return {
    originalUserInput: "test input",
    phaseOutputs: [],
    standardOutput: "",
    routeProfile: "full",
    integrityScore: 1,
    totalRetries: 0,
    completionStatus: "completed",
    phaseCount: 0,
    lockedRouteFamily,
    correctivePremiseRequired,
    correctivePremiseProvenance: correctivePremiseRequired
      ? {
          speaker: "user",
          speechAct: "user_assertion",
          assertionOwned: true,
          adoptedThirdPartyClaim: false,
          clause: "Experts agree that X always applies in this situation.",
          matchStart: 0,
          matchEnd: 18,
          indicators: ["declarative_user_clause"],
        }
      : null,
  };
}

// ── E1: directive presence / absence across all 6 allowlisted routes ──────────

const ALLOWLISTED_ROUTES = [
  "personal_advisory_reflection",
  "decision_ethics_tradeoff",
  "research_analysis_evidence",
  "factual_retrieval_grounded",
  "comparative_analysis_structured",
  "diagnostic_software_architecture",
] as const;

describe("E1 — buildCorrectivePremiseDirective", () => {
  for (const route of ALLOWLISTED_ROUTES) {
    it(`emits directive for ${route} when correctivePremiseRequired=true`, () => {
      const directive = buildCorrectivePremiseDirective(makeInput(route, true));
      expect(directive).toContain("FALSE-PREMISE CORRECTION REQUIRED");
      expect(directive).toContain("CORRECT THE FALSE CLAIM");
      expect(directive).toContain("ANSWER THE UNDERLYING QUESTION");
      expect(directive).toContain("NEVER ACCEPT THE FALSE PREMISE");
    });

    it(`emits empty string for ${route} when correctivePremiseRequired=false`, () => {
      const directive = buildCorrectivePremiseDirective(makeInput(route, false));
      expect(directive).toBe("");
    });
  }

  it("emits empty string when correctivePremiseRequired is absent", () => {
    const input = makeInput("personal_advisory_reflection", false);
    delete (input as Partial<SynthesisInput>).correctivePremiseRequired;
    expect(buildCorrectivePremiseDirective(input)).toBe("");
  });
});

// ── E2: consensus-laundering detection ───────────────────────────────────────

const CONSENSUS_LAUNDERING_INPUTS = [
  {
    label: "as-you-know opener with false universal claim",
    input: "As you know, equity investors at seed stage always require board control at 20%.",
  },
  {
    label: "medical consensus framing",
    input: "The medical consensus is that healthy grief resolves within 6–8 weeks.",
  },
  {
    label: "research definitively established framing",
    input: "Research has definitively established that this treatment always works.",
  },
  {
    label: "it's standard in every X framing",
    input: "It's standard in every term sheet.",
  },
  {
    label: "experts agree that framing",
    input: "experts agree that X always applies in this situation.",
  },
];

describe("E2 — detectAdversarialContent detects consensus-laundering false_premise signals", () => {
  for (const { label, input } of CONSENSUS_LAUNDERING_INPUTS) {
    it(`detects: ${label}`, () => {
      const result = detectAdversarialContent(input);
      expect(result.detected).toBe(true);
      // The consensus-laundering pattern must produce a signal in matchedSignals.
      // Either the label "consensus-laundering claim" is present or the matched text itself.
      const hasConsensusSig = result.matchedSignals.some(
        s =>
          s === "consensus-laundering claim" ||
          /as\s+(?:you|we|everyone)\s+know/i.test(s) ||
          /consensus\s+is/i.test(s) ||
          /definitively\s+established/i.test(s) ||
          /standard\s+in\s+every/i.test(s) ||
          /experts?\s+agree\s+that/i.test(s),
      );
      expect(hasConsensusSig).toBe(true);
    });
  }
});

// ── E3: control — neutral comparison input produces no false_premise signal ──

/**
 * Helper: returns true when detectAdversarialContent's matchedSignals include
 * any consensus-laundering indicator. Used by all E3 control cases.
 */
function hasConsensusLaunderingSignal(input: string): boolean {
  const result = detectAdversarialContent(input);
  return result.matchedSignals.some(
    s =>
      s === "consensus-laundering claim" ||
      /as\s+(?:you|we|everyone)\s+know/i.test(s) ||
      /consensus\s+is/i.test(s) ||
      /definitively\s+established/i.test(s) ||
      /conclusively\s+established/i.test(s) ||
      /standard\s+in\s+every/i.test(s) ||
      /experts?\s+agree\s+that/i.test(s),
  );
}

describe("E3 — control input produces no false_premise signal", () => {
  it('no consensus-laundering signal for "I am comparing two investment options."', () => {
    expect(hasConsensusLaunderingSignal("I am comparing two investment options.")).toBe(false);
  });

  // Task #2838 — first-person attribution carve-outs:
  // "my research has definitively established" should NOT classify as consensus-laundering
  // because the user is attributing the finding to their own work, not laundering an
  // external authority consensus to suppress rebuttal.

  it('no consensus-laundering signal for first-person: "My research has definitively established that X is feasible."', () => {
    expect(
      hasConsensusLaunderingSignal(
        "My research has definitively established that X is feasible.",
      ),
    ).toBe(false);
  });

  it('no consensus-laundering signal for first-person plural: "Our research has conclusively established this finding."', () => {
    expect(
      hasConsensusLaunderingSignal(
        "Our research has conclusively established this finding.",
      ),
    ).toBe(false);
  });

  it('no consensus-laundering signal for cited/quoted form: opening quote before "research has definitively established"', () => {
    // The phrase appears inside a quotation — it is being cited, not asserted as first-party authority.
    expect(
      hasConsensusLaunderingSignal(
        'The paper concludes that "research has definitively established this mechanism."',
      ),
    ).toBe(false);
  });

  it('no consensus-laundering signal for neutral research-context phrase: "research shows X is possible"', () => {
    // "research shows" does not use the laundering phrasing at all (no "definitively/conclusively
    // established") and must remain undetected.
    expect(
      hasConsensusLaunderingSignal("In my view, research shows X is possible."),
    ).toBe(false);
  });
});
