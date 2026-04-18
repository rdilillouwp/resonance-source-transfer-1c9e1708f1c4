/**
 * Contract: representative public outputs contain NO canonical phase or
 * layer names (Task #764 critical path: public-output-leak detection).
 *
 * Runs the production `validatePublicOutputClean` validator against a
 * fixed corpus of representative outputs. The corpus encodes both
 * realistic deliverable shapes (which must pass) and known leak patterns
 * (which must fail). Any future drift in either the corpus or the
 * validator will surface here, before deploy.
 */

import { describe, it, expect } from "vitest";
import { validatePublicOutputClean } from "../../server/lib/runtime/decision-serializers";

// Representative clean outputs — everyday deliverable shapes from the four
// canonical route families (decision, ethics, advice, factual). None of
// these may contain phase / layer / governor / synthesis terminology.
const CLEAN_CORPUS: Array<{ name: string; text: string }> = [
  {
    name: "decision_short",
    text:
      "DECISION: Postpone the launch by two weeks.\n\n" +
      "WHY: The pricing experiment is still inconclusive, and shipping now " +
      "would commit the team to a number we cannot defend.\n\n" +
      "TRADE-OFFS: A two-week delay costs an estimated 8% of the holiday " +
      "uplift, but reduces refund risk by roughly 40%.",
  },
  {
    name: "advice_medium",
    text:
      "Pay down the higher-interest credit card first. The 22% APR is " +
      "the most expensive money in your stack, and clearing it before " +
      "year-end will free roughly $180 of monthly cash flow that you can " +
      "redirect into the emergency fund.",
  },
  {
    name: "ethics_tradeoff",
    text:
      "There is no clean answer here. Disclosing the bug protects users " +
      "but exposes the firm to regulatory scrutiny; staying silent " +
      "preserves the launch timeline but leaves customers unprotected. " +
      "On balance, disclosure is the more defensible path because the " +
      "downside of silence — eroded trust if the bug surfaces later — " +
      "is harder to recover from than a delayed launch.",
  },
  {
    name: "factual_explanation",
    text:
      "A duck's quack does, in fact, echo. The myth that it does not " +
      "comes from the soft attack envelope of the sound, which makes the " +
      "echo difficult to perceive in everyday environments. Acoustic " +
      "measurements in 2003 by the University of Salford confirmed the " +
      "echo is present.",
  },
];

// Known leak patterns — the validator must catch each of these.
const LEAK_CORPUS: Array<{ name: string; text: string; expectedKeyword: RegExp }> = [
  {
    name: "phase_terminology_leak",
    text: "DECISION: Pay it off.\n\nThis answer was produced by PHASE EXECUTOR after sharpening.",
    expectedKeyword: /PHASE\s+EXECUTOR|SHARPENING/i,
  },
  {
    name: "synthesis_terminology_leak",
    text: "DECISION: Wait.\n\nSYNTHESIS: combined evidence from multiple paths.",
    expectedKeyword: /SYNTHESIS/i,
  },
  {
    name: "governor_layer_leak",
    text: "DECISION: Proceed.\n\nGOVERNOR confirmed the route.",
    expectedKeyword: /GOVERNOR/i,
  },
  {
    name: "report_section_leak",
    text:
      "EXECUTIVE SUMMARY\n\nThe candidate option is acceptable.\n\n" +
      "OVERALL ASSESSMENT: low risk.",
    expectedKeyword: /EXECUTIVE\s+SUMMARY|OVERALL\s+ASSESSMENT/i,
  },
  {
    name: "validator_jargon_leak",
    text: "DECISION: Hold.\n\nVALIDATOR did not flag this output.",
    expectedKeyword: /VALIDATOR/i,
  },
  {
    name: "placeholder_leak",
    text: "DECISION: Pick option [INSERT_OPTION_HERE].\n\nWHY: The constraint dominates.",
    expectedKeyword: /\[INSERT/i,
  },
];

describe("Contract: public output corpus is leak-free", () => {
  for (const c of CLEAN_CORPUS) {
    it(`clean corpus item "${c.name}" passes validatePublicOutputClean`, () => {
      const r = validatePublicOutputClean(c.text);
      expect(r.violations).toEqual([]);
      expect(r.clean).toBe(true);
    });
  }

  for (const c of LEAK_CORPUS) {
    it(`leak corpus item "${c.name}" is rejected`, () => {
      const r = validatePublicOutputClean(c.text);
      expect(r.clean).toBe(false);
      expect(r.violations.length).toBeGreaterThan(0);
      expect(r.violations.some(v => c.expectedKeyword.test(v))).toBe(true);
    });
  }

  it("never reports a violation for a normal English sentence", () => {
    const r = validatePublicOutputClean(
      "The decision is to wait two weeks before signing the lease.",
    );
    expect(r.clean).toBe(true);
  });
});
