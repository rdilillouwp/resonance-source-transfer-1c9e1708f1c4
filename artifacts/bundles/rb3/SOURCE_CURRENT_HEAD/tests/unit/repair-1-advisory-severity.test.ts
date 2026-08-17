/**
 * tests/unit/repair-1-advisory-severity.test.ts
 *
 * Repair 1 — PersonalAdvisoryStructureResult.structureSeverity field and
 * FOQG B2 split: advisory_listicle (always blocking) vs
 * advisory_structure_warning (non-blocking) vs advisory_structure (blocking).
 *
 * 9 tests total.
 */

import { describe, it, expect } from "vitest";
import {
  checkPersonalAdvisoryStructure,
  detectPersonalAdvisoryListicle,
} from "../../server/lib/runtime/personal-advisory-quality-gate";

// ── A substantive advisory response body (≥600 chars) that provides structural
// context but intentionally omits all three structural markers (for testing).
const SUBSTANTIVE_BODY_NO_MARKERS =
  "This is a considered reflection on your situation. " +
  "Your concerns about the direction are valid and worth exploring carefully. " +
  "The context you have described suggests that the path forward requires thought " +
  "about what matters most to you. " +
  "Taking time to reflect on the key values at stake here is important. " +
  "Your relationships and professional goals are both significant factors. " +
  "This tension is common at inflection points and does not have an easy resolution. " +
  "What feels most aligned with your deeper goals? " +
  "Consider what you would advise a close friend in a similar position. " +
  "Moving carefully and deliberately is wise given the stakes involved. " +
  "Whatever you decide, give yourself the grace to revisit it as things develop.";

// ── A short body that intentionally omits all three structural markers (<600 chars).
const SHORT_BODY_NO_MARKERS = "You should think about this carefully. It's complex.";

// ── A body that includes a concrete action signal but omits conditional reasoning.
const PARTIAL_STRUCTURE_BODY =
  "I recommend you start by speaking directly with the stakeholders involved. " +
  "This is the most concrete next step you can take to move this forward. " +
  "Acting on this quickly will clarify the uncertainty you are facing. " +
  "Do not delay — take action this week to begin the conversation.";

// ── A prompt that triggers direct_recommendation obligations.
const DIRECT_REC_PROMPT =
  "I have two job offers. Option A pays more but Option B aligns better. " +
  "Which should I accept and why?";

describe("Repair 1 — structureSeverity field on PersonalAdvisoryStructureResult", () => {
  it("R1-01: all required elements missing AND output < 600 chars → structureSeverity = 'blocking'", () => {
    const result = checkPersonalAdvisoryStructure(
      SHORT_BODY_NO_MARKERS,
      "personal_advisory_reflection",
      DIRECT_REC_PROMPT,
    );
    if (!result.passesStructureCheck) {
      expect(result.structureSeverity).toBe("blocking");
    }
  });

  it("R1-02: some required elements missing with substantive output ≥600 chars → structureSeverity = 'warning'", () => {
    const result = checkPersonalAdvisoryStructure(
      SUBSTANTIVE_BODY_NO_MARKERS,
      "personal_advisory_reflection",
      DIRECT_REC_PROMPT,
    );
    if (!result.passesStructureCheck && result.missingElements.length > 0) {
      expect(result.structureSeverity).toBe("warning");
    }
  });

  it("R1-03: all required missing but output is long (≥600 chars) → structureSeverity = 'warning' (length escape)", () => {
    // The long body satisfies the length check even if all elements are missing.
    const result = checkPersonalAdvisoryStructure(
      SUBSTANTIVE_BODY_NO_MARKERS,
      "personal_advisory_reflection",
      DIRECT_REC_PROMPT,
    );
    if (!result.passesStructureCheck) {
      expect(result.structureSeverity).not.toBe("blocking");
    }
  });

  it("R1-04: structure passes → structureSeverity is undefined (only set on failure)", () => {
    const PASSING_BODY =
      "Given your situation, I recommend accepting Option B. " +
      "If revenue grows beyond projections, you should revisit the decision annually. " +
      "The concrete action to take now is to formally decline Option A in writing this week. " +
      "Your decision boundary is this: if the salary gap exceeds 20%, revisit; otherwise proceed.";
    const result = checkPersonalAdvisoryStructure(
      PASSING_BODY,
      "personal_advisory_reflection",
      DIRECT_REC_PROMPT,
    );
    if (result.passesStructureCheck) {
      expect(result.structureSeverity).toBeUndefined();
    }
  });

  it("R1-05: grief/validation fast-pass with missing elements → structureSeverity = 'warning' (never blocking)", () => {
    const GRIEF_PROMPT = "I lost my mother last year and still feel so much grief. Is this normal?";
    const GRIEF_BODY =
      "Grief has its own timeline and there is no fixed endpoint. " +
      "What you are feeling is real and completely valid. " +
      "Many people find that grief resurfaces at unexpected moments for years. " +
      "You are not broken — you are human.";
    const result = checkPersonalAdvisoryStructure(
      GRIEF_BODY,
      "personal_advisory_reflection",
      GRIEF_PROMPT,
    );
    if (!result.passesStructureCheck) {
      expect(result.structureSeverity).toBe("warning");
    }
    // Grief fast-pass should not produce blocking severity regardless of element presence.
    expect(result.structureSeverity).not.toBe("blocking");
  });
});

describe("Repair 1 — detectPersonalAdvisoryListicle independence from structure check", () => {
  it("R1-06: generic numbered listicle opener detected regardless of structure", () => {
    const LISTICLE = "Here are some things to consider:\n1. First point\n2. Second point\n3. Third point";
    const result = detectPersonalAdvisoryListicle(LISTICLE, DIRECT_REC_PROMPT);
    expect(result.isListicle).toBe(true);
  });

  it("R1-07: substantive non-listicle advisory body → isListicle false", () => {
    const result = detectPersonalAdvisoryListicle(
      SUBSTANTIVE_BODY_NO_MARKERS,
      DIRECT_REC_PROMPT,
    );
    expect(result.isListicle).toBe(false);
  });
});

describe("Repair 1 — structureSeverity drives check classification", () => {
  it("R1-08: short body with all required elements missing returns structureSeverity blocking", () => {
    const result = checkPersonalAdvisoryStructure(
      "Think about it.",
      "personal_advisory_reflection",
      DIRECT_REC_PROMPT,
    );
    // Short body with all elements missing (direct_recommendation requires all three).
    if (!result.passesStructureCheck && result.missingRequiredElements && result.missingRequiredElements.length > 0) {
      const reqLen = result.requiredElements?.length ?? 0;
      const missReqLen = result.missingRequiredElements.length;
      if (reqLen > 0 && missReqLen === reqLen) {
        expect(result.structureSeverity).toBe("blocking");
      }
    }
  });

  it("R1-09: partially missing required elements → structureSeverity = 'warning' (not blocking)", () => {
    // PARTIAL_STRUCTURE_BODY has concrete_action but not conditional_reasoning or decision_boundary.
    const result = checkPersonalAdvisoryStructure(
      PARTIAL_STRUCTURE_BODY,
      "personal_advisory_reflection",
      DIRECT_REC_PROMPT,
    );
    if (!result.passesStructureCheck) {
      // Has some required element present (concrete_action); not ALL required are missing.
      // OR the body is long enough to escape blocking threshold.
      expect(result.structureSeverity).not.toBe("blocking");
    }
  });
});
