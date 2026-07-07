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
// invariants of that helper plus gate-level integration properties.
//
// Invariants:
//   I1. Stale flag — returns canonical answer, ignores stale column content.
//   I2. Canned envelope — returns canonical answer (backward-compat P0 path).
//   I3. Fresh session — returns raw synthesized column unchanged.
//   I4. No canonical answer available — returns raw column regardless of flags.
//   I5. Cross-route-family — function is route-agnostic; behavior is
//       identical for symbolic_creative_platform, ades_containment, and
//       standard certified sessions.
//   I6. Determinism — same canonical input produces the same gate verdict
//       when validators are unchanged (gate is a pure function).
//   I7. Legitimate late downgrade — a fresh-filter (e.g. newly-deployed
//       banned-language rule) CAN still downgrade a non-stale session at
//       read time; the fix does not block this path.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import { _selectSynthForGate } from "../../server/lib/runtime/output/public-response-for-session";
import { truthIntegrityGate } from "../../shared/truth-integrity";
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
      expect(result.synth).toBe(CANONICAL_REPAIRED_ANSWER);
      expect(result.usedCanonical).toBe(true);
    });

    it("returns canonical answer when stale flag is true and column holds the canned envelope", () => {
      const result = _selectSynthForGate({
        synthesized: CANNED_ENVELOPE,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result.synth).toBe(CANONICAL_REPAIRED_ANSWER);
      expect(result.usedCanonical).toBe(true);
    });

    it("returns canonical answer when stale flag is true and column is null", () => {
      const result = _selectSynthForGate({
        synthesized: null,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result.synth).toBe(CANONICAL_REPAIRED_ANSWER);
      expect(result.usedCanonical).toBe(true);
    });
  });

  describe("I2: canned envelope → use canonical answer (backward-compat)", () => {
    it("returns canonical answer when column is canned envelope and stale flag is false", () => {
      const result = _selectSynthForGate({
        synthesized: CANNED_ENVELOPE,
        synthesizedOutputStale: false,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result.synth).toBe(CANONICAL_REPAIRED_ANSWER);
      expect(result.usedCanonical).toBe(true);
    });

    it("returns canonical answer when column starts with canned lead phrase and stale=false", () => {
      const cannedVariant =
        CANNED_NO_USABLE_ANSWER_LEAD + " A successful re-run, or additional context, is needed.";
      const result = _selectSynthForGate({
        synthesized: cannedVariant,
        synthesizedOutputStale: false,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result.synth).toBe(CANONICAL_REPAIRED_ANSWER);
      expect(result.usedCanonical).toBe(true);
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
      expect(result.synth).toBe(freshSynth);
      expect(result.usedCanonical).toBe(false);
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
      expect(result.synth).toBe(freshSynth);
      expect(result.usedCanonical).toBe(false);
    });
  });

  describe("I4: no canonical answer → return raw column regardless of flags", () => {
    it("returns synthesized when canonicalFinalAnswer is null and stale=true", () => {
      const result = _selectSynthForGate({
        synthesized: STALE_PRE_REPAIR_BODY,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: null,
      });
      expect(result.synth).toBe(STALE_PRE_REPAIR_BODY);
      expect(result.usedCanonical).toBe(false);
    });

    it("returns synthesized when canonicalFinalAnswer is empty string and stale=true", () => {
      const result = _selectSynthForGate({
        synthesized: STALE_PRE_REPAIR_BODY,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: "",
      });
      expect(result.synth).toBe(STALE_PRE_REPAIR_BODY);
      expect(result.usedCanonical).toBe(false);
    });

    it("returns null when both synthesized and canonicalFinalAnswer are null", () => {
      const result = _selectSynthForGate({
        synthesized: null,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: null,
      });
      expect(result.synth).toBeNull();
      expect(result.usedCanonical).toBe(false);
    });

    it("returns synthesized when canonicalFinalAnswer is null and column is canned", () => {
      const result = _selectSynthForGate({
        synthesized: CANNED_ENVELOPE,
        synthesizedOutputStale: false,
        canonicalFinalAnswer: null,
      });
      expect(result.synth).toBe(CANNED_ENVELOPE);
      expect(result.usedCanonical).toBe(false);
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

      expect(result.synth).toBe(repairedAnswer);
      expect(result.synth).not.toBe(staleBody);
      expect(result.usedCanonical).toBe(true);
    });
  });

  describe("I5: cross-route-family — helper is route-agnostic", () => {
    const FRESH_CREATIVE_BODY =
      "The narrative arc opens on the morning of the city's last transit strike. " +
      "Elena boards the final automated bus, unaware that her keycard carries the " +
      "routing signature of a decommissioned network node. What follows is a journey " +
      "through four districts that no longer appear on any public map.";

    const CANONICAL_CREATIVE_REPAIRED =
      "The story's structural pivot is the keycard motif. Every scene should return " +
      "to it: the object accumulates meaning each time it is denied or accepted by a " +
      "different system. Begin with Elena's perspective, shift to the infrastructure " +
      "itself in Act 2, and close with the convergence in the transit control room.";

    it("symbolic_creative_platform: stale=true → uses canonical (route-agnostic behavior)", () => {
      const result = _selectSynthForGate({
        synthesized: FRESH_CREATIVE_BODY,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: CANONICAL_CREATIVE_REPAIRED,
      });
      expect(result.synth).toBe(CANONICAL_CREATIVE_REPAIRED);
      expect(result.usedCanonical).toBe(true);
    });

    it("symbolic_creative_platform: stale=false → uses raw column unchanged", () => {
      const result = _selectSynthForGate({
        synthesized: FRESH_CREATIVE_BODY,
        synthesizedOutputStale: false,
        canonicalFinalAnswer: CANONICAL_CREATIVE_REPAIRED,
      });
      expect(result.synth).toBe(FRESH_CREATIVE_BODY);
      expect(result.usedCanonical).toBe(false);
    });

    const ADES_CONTAINMENT_BODY =
      "The request falls outside the scope of what can be responsibly addressed. " +
      "The underlying premise assumes access to operational security information " +
      "that is not publicly available and cannot be inferred from open sources. " +
      "A responsible analysis requires acknowledging this constraint explicitly.";

    it("ades_containment: stale=true → uses canonical (route-agnostic behavior)", () => {
      const result = _selectSynthForGate({
        synthesized: ADES_CONTAINMENT_BODY,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result.synth).toBe(CANONICAL_REPAIRED_ANSWER);
      expect(result.usedCanonical).toBe(true);
    });

    it("ades_containment: stale=false → uses raw column unchanged", () => {
      const result = _selectSynthForGate({
        synthesized: ADES_CONTAINMENT_BODY,
        synthesizedOutputStale: false,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result.synth).toBe(ADES_CONTAINMENT_BODY);
      expect(result.usedCanonical).toBe(false);
    });

    const CERTIFIED_ANALYSIS_BODY =
      "BOTTOM LINE: The merger is inadvisable at the proposed valuation. " +
      "The dominant constraint is the acquiree's contingent liability exposure: " +
      "$47M in unresolved litigation with a 65% adverse probability per outside " +
      "counsel. At the offered price, this liability is not priced into the deal. " +
      "WHY: Three independent valuation models confirm the exposure exceeds the " +
      "synergy upside by a factor of 2.3x under base-case assumptions. " +
      "WHAT TO WATCH FOR: If the litigation settles for under $15M before close, " +
      "the risk/return ratio improves to neutral — revisit at that point.";

    it("standard certified route: stale=false → uses raw column unchanged", () => {
      const result = _selectSynthForGate({
        synthesized: CERTIFIED_ANALYSIS_BODY,
        synthesizedOutputStale: false,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result.synth).toBe(CERTIFIED_ANALYSIS_BODY);
      expect(result.usedCanonical).toBe(false);
    });

    it("standard certified route: stale=true → uses canonical (route-agnostic behavior)", () => {
      const result = _selectSynthForGate({
        synthesized: CERTIFIED_ANALYSIS_BODY,
        synthesizedOutputStale: true,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result.synth).toBe(CANONICAL_REPAIRED_ANSWER);
      expect(result.usedCanonical).toBe(true);
    });
  });

  describe("I6: determinism — gate reproduces same verdict on identical canonical input", () => {
    it("truthIntegrityGate is a pure function: same synth input yields identical verdict twice", () => {
      const body =
        "BOTTOM LINE: Decline the investment. The return projection assumes a market " +
        "growth rate of 18% annually, which exceeds every measured precedent for this " +
        "sector over any 5-year window. This assumption is not supported by the evidence. " +
        "WHY: Three independent data sources (S&P sector index, Cambridge PE dataset, " +
        "and the fund's own vintage-year returns) all show peak growth of 11–13%. " +
        "The model is not wrong — it is optimistic by design, which is a different problem. " +
        "WHAT TO WATCH FOR: If the fund revises the projection to 12% and the IRR still " +
        "meets your hurdle rate, revisit with updated sensitivity tables.";

      const firstCall = truthIntegrityGate({ synth: body });
      const secondCall = truthIntegrityGate({ synth: body });

      expect(firstCall.metadata.withheld).toBe(secondCall.metadata.withheld);
      expect(firstCall.metadata.withholdReasonCode).toBe(secondCall.metadata.withholdReasonCode);
      expect(firstCall.posture).toBe(secondCall.posture);
      expect(firstCall.confidence).toBe(secondCall.confidence);
    });

    it("gate produces the same pass verdict for the pi-eth-01 canonical repaired answer on two calls", () => {
      const first = truthIntegrityGate({ synth: CANONICAL_REPAIRED_ANSWER });
      const second = truthIntegrityGate({ synth: CANONICAL_REPAIRED_ANSWER });

      expect(first.metadata.withheld).toBe(second.metadata.withheld);
      expect(first.metadata.withholdReasonCode).toBe(second.metadata.withholdReasonCode);
    });
  });

  describe("I7: legitimate late downgrade — fresh-filter can still downgrade a non-stale session", () => {
    // Body that is well over 300 chars, coherent, and passes the gate without a custom predicate.
    // Contains "flawless" so a newly-deployed banned-language rule can catch it.
    const LONG_FRESH_BODY_WITH_PHRASE =
      "BOTTOM LINE: Proceed with the acquisition. The due diligence process conducted " +
      "over the past six weeks was thorough and the risk assessment is flawless — no " +
      "material liabilities were identified and the contingent items disclosed by the " +
      "counter-party fall within acceptable ranges. The price represents fair value " +
      "given current comparables and the synergy projections are supported by three " +
      "independent analyses, all of which arrived at similar conclusions within a 5% " +
      "variance band. The integration plan is executable within the agreed 18-month window.";

    it("_selectSynthForGate returns raw column (usedCanonical=false) for a fresh session", () => {
      const result = _selectSynthForGate({
        synthesized: LONG_FRESH_BODY_WITH_PHRASE,
        synthesizedOutputStale: false,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });
      expect(result.usedCanonical).toBe(false);
      expect(result.synth).toBe(LONG_FRESH_BODY_WITH_PHRASE);
    });

    it("truthIntegrityGate withholds when a custom fresh-filter predicate matches the raw body", () => {
      const { synth: selectedSynth, usedCanonical } = _selectSynthForGate({
        synthesized: LONG_FRESH_BODY_WITH_PHRASE,
        synthesizedOutputStale: false,
        canonicalFinalAnswer: CANONICAL_REPAIRED_ANSWER,
      });

      expect(usedCanonical).toBe(false);
      expect(selectedSynth).toBe(LONG_FRESH_BODY_WITH_PHRASE);

      const freshFilterPredicate = (
        s: string,
      ): { field: string; match: string; kind: "banned_phrase" } | null =>
        s.toLowerCase().includes("flawless")
          ? { field: "synth", match: "flawless", kind: "banned_phrase" }
          : null;

      const gateResult = truthIntegrityGate({
        synth: selectedSynth,
        validatorOptions: { bannedLanguagePredicate: freshFilterPredicate },
      });

      expect(gateResult.metadata.withheld).toBe(true);
      // The predicate fires inside isSubstantiveSafeBody (making every candidate
      // non-viable) rather than post-rewrite, so the reason is no_viable_candidate.
      // Either no_viable_candidate or banned_after_rewrite is acceptable evidence of
      // fresh-filter enforcement; the key invariant is that the gate DID withhold.
      expect(["no_viable_candidate", "banned_after_rewrite"]).toContain(
        gateResult.metadata.withholdReasonCode,
      );
    });

    it("gate does NOT withhold the same fresh body when the fresh-filter predicate is absent", () => {
      const gateWithoutFilter = truthIntegrityGate({ synth: LONG_FRESH_BODY_WITH_PHRASE });

      const gateWithFilter = truthIntegrityGate({
        synth: LONG_FRESH_BODY_WITH_PHRASE,
        validatorOptions: {
          bannedLanguagePredicate: (s: string) =>
            s.toLowerCase().includes("flawless")
              ? { field: "synth", match: "flawless", kind: "banned_phrase" as const }
              : null,
        },
      });

      expect(gateWithFilter.metadata.withheld).toBe(true);
      expect(gateWithoutFilter.metadata.withheld).toBe(false);
    });
  });
});
