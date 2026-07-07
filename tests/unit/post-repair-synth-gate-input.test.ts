// ═══════════════════════════════════════════════════════════════════════════
// Task #2307 — Post-repair answer discard bug — regression coverage.
//
// Root cause: `public-response-for-session.ts` fed the truth-integrity gate
// the raw `session.synthesizedOutput` column even when that column was stale
// (the `synthesized_output_stale` DB flag = true), causing the gate to
// coherence-floor on a pre-repair body and return a withheld envelope to the
// user even though the repair pass committed a substantive answer into
// `terminalOutcome.finalAnswer`.
//
// The fix adds `_selectSynthForGate`, a pure helper that substitutes the
// canonical V2 finalAnswer whenever `synthesizedOutputStale === true` OR the
// column holds the canned "no-usable-answer" envelope.  This file locks the
// four invariants of that helper.
//
// Invariants:
//   I1. Stale flag — returns canonical answer, ignores stale column content.
//   I2. Canned envelope — returns canonical answer (backward-compat P0 path).
//   I3. Fresh session — returns raw synthesized column unchanged.
//   I4. No canonical answer available — returns raw column regardless of flags.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import { _selectSynthForGate } from "../../server/lib/runtime/output/public-response-for-session";
import { CANNED_NO_USABLE_ANSWER_LEAD } from "../../shared/source-precedence";

const STALE_PRE_REPAIR_BODY =
  "This is a detailed analysis of the situation. It was written during the initial " +
  "synthesis pass before the repair pass ran and should not be served to the user. " +
  "It contains substantial text but is coherence-incompatible with the repaired answer " +
  "that was committed into terminalOutcome.finalAnswer after reclassification.";

const CANONICAL_REPAIRED_ANSWER =
  "BOTTOM LINE: Proceed with the contract revision. " +
  "The dominant constraint is the rent-escalator clause which pushes Year-3 monthly " +
  "costs past your stated ceiling of $2,500. Recommended next action: request the cap " +
  "rider in writing before signing. " +
  "WHY: Both the financial model and the legal analysis confirm the escalator risk is " +
  "not offset by the concessions offered. The risk/return ratio does not support " +
  "proceeding without the rider. " +
  "WHAT TO WATCH FOR: If the landlord refuses the rider, the correct decision is to " +
  "walk away — the alternative unit in Building B at $2,300/month carries no escalator " +
  "and is the superior choice under the stated constraints.";

const CANNED_ENVELOPE =
  CANNED_NO_USABLE_ANSWER_LEAD +
  " The run did not produce a usable answer body for this request.";

describe("Task #2307 — _selectSynthForGate invariants", () => {
  describe("I1: synthesizedOutputStale=true → use canonical answer", () => {
    it("returns canonical answer when stale flag is true and column holds a real pre-repair body", () => {
      const result = _selectSynthForGate({
        synthesized: STALE_PRE_REPAIR_BODY,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result).toBe(CANONICAL_REPAIRED_ANSWER);
    });

    it("returns canonical answer when stale flag is true and column holds the canned envelope", () => {
      const result = _selectSynthForGate({
        synthesized: CANNED_ENVELOPE,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result).toBe(CANONICAL_REPAIRED_ANSWER);
    });

    it("returns canonical answer when stale flag is true and column is null", () => {
      const result = _selectSynthForGate({
        synthesized: null,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result).toBe(CANONICAL_REPAIRED_ANSWER);
    });
  });

  describe("I2: canned envelope → use canonical answer (backward-compat)", () => {
    it("returns canonical answer when column is canned envelope and stale flag is false", () => {
      const result = _selectSynthForGate({
        synthesized: CANNED_ENVELOPE,
        synthesizedOutputStale: false,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result).toBe(CANONICAL_REPAIRED_ANSWER);
    });

    it("returns canonical answer when column starts with canned lead phrase and stale=false", () => {
      const cannedVariant =
        CANNED_NO_USABLE_ANSWER_LEAD + " A successful re-run, or additional context, is needed.";
      const result = _selectSynthForGate({
        synthesized: cannedVariant,
        synthesizedOutputStale: false,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result).toBe(CANONICAL_REPAIRED_ANSWER);
    });
  });

  describe("I3: fresh session (stale=false, not canned) → use raw column", () => {
    it("returns raw synthesized when stale=false and column is substantive", () => {
      const freshSynth =
        "BOTTOM LINE: Reject the offer. The valuation is 40% above comparables and " +
        "the contingency waivers create unacceptable downside exposure.";
      const result = _selectSynthForGate({
        synthesized: freshSynth,
        synthesizedOutputStale: false,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result).toBe(freshSynth);
    });

    it("returns raw synthesized even when canonical answer differs (fresh session)", () => {
      const freshSynth =
        "BOTTOM LINE: Accept the revised terms. The net present value favors acceptance " +
        "given the 3-year lock-in and the counter-party's creditworthiness profile.";
      const differentCanonical =
        "BOTTOM LINE: Reject the revised terms outright and negotiate further.";
      const result = _selectSynthForGate({
        synthesized: freshSynth,
        synthesizedOutputStale: false,
        canonicalFinalAnswer: differentCanonical,
      });
      expect(result).toBe(freshSynth);
    });
  });

  describe("I4: no canonical answer → return raw column regardless of flags", () => {
    it("returns synthesized when canonicalFinalAnswer is null and stale=true", () => {
      const result = _selectSynthForGate({
        synthesized: STALE_PRE_REPAIR_BODY,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: null,
      });
      expect(result).toBe(STALE_PRE_REPAIR_BODY);
    });

    it("returns synthesized when canonicalFinalAnswer is empty string and stale=true", () => {
      const result = _selectSynthForGate({
        synthesized: STALE_PRE_REPAIR_BODY,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: "",
      });
      expect(result).toBe(STALE_PRE_REPAIR_BODY);
    });

    it("returns null when both synthesized and canonicalFinalAnswer are null", () => {
      const result = _selectSynthForGate({
        synthesized: null,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: null,
      });
      expect(result).toBeNull();
    });

    it("returns synthesized when canonicalFinalAnswer is null and column is canned", () => {
      const result = _selectSynthForGate({
        synthesized: CANNED_ENVELOPE,
        synthesizedOutputStale: false,
        canonicalFinalAnswer: null,
      });
      expect(result).toBe(CANNED_ENVELOPE);
    });
  });

  describe("pi-eth-01 exact reproduction", () => {
    it("reproduces the pi-eth-01 scenario: stale real body is replaced by canonical repaired answer", () => {
      const staleBody =
        "The ethical framework you are describing raises questions about the " +
        "relationship between oversight mechanisms and institutional accountability. " +
        "There are several perspectives worth considering, each with merit depending " +
        "on the values framework applied. The tension between procedural and " +
        "substantive conceptions of ethics is central here.";

      const repairedAnswer =
        "BOTTOM LINE: The oversight structure is ethically compromised and should be " +
        "restructured. The dominant constraint is institutional capture: the reviewing " +
        "body reports to the entity it is meant to review, removing the independence " +
        "that makes oversight credible. Recommended next action: escalate to the " +
        "independent audit committee with a formal request for structural separation. " +
        "WHY: Procedural compliance without structural independence is security theater, " +
        "not accountability. The evidence shows three prior instances where the same " +
        "structure suppressed adverse findings. WHAT TO WATCH FOR: If the audit " +
        "committee declines to act, the correct escalation path is the regulatory " +
        "body, not further internal review.";

      const result = _selectSynthForGate({
        synthesized: staleBody,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: repairedAnswer,
      });

      expect(result).toBe(repairedAnswer);
      expect(result).not.toBe(staleBody);
    });
  });
});
