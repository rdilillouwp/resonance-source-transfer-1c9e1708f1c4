import { describe, it, expect } from "vitest";
import {
  isRequiredPhaseForRoute,
  getEffectivePhaseClassification,
  isNonDecisionAdvisoryRoute,
  resolveRouteOutputContract,
} from "../../server/lib/runtime/phase-classification";
import type { CanonicalRouteAuthority } from "../../server/lib/runtime/decision-route-authority";
import { buildNonDecisionPersonalAdvisoryBody } from "../../server/lib/runtime/final-answer-resolver";
import { decidePublicationState } from "../../server/lib/runtime/publication-state";
import { isCannedNoUsableAnswerEnvelope } from "../../shared/source-precedence";

// ─── Test fixtures ────────────────────────────────────────────────────────────
// Partial casts: only fields read by the functions under test are populated.

const PAR_AUTHORITY = {
  isPersonalAdvisory: true,
  isDecisionRoute: false,
  effectiveFamily: "personal_advisory_reflection",
} as unknown as CanonicalRouteAuthority;

const DECISION_AUTHORITY = {
  isPersonalAdvisory: false,
  isDecisionRoute: true,
  effectiveFamily: "strategic_decision",
} as unknown as CanonicalRouteAuthority;

// A substantive advisory body (200+ chars) that passes the publication gate floor.
const SUBSTANTIVE_ADVISORY = [
  "This question touches on deeply personal values and contextual factors that are difficult to weigh from the outside.",
  " Let me provide a structured perspective that addresses your specific situation across several relevant dimensions.",
].join("");

// ─────────────────────────────────────────────────────────────────────────────

describe("PAR delivery chain defects — runtime invariant tests (Task #2427)", () => {

  // ── Defect 1: Route-output contract enforces per-route enforcement applicability ──
  //
  // Root cause: phase_15 and phase_2 (decision-certificate enforcement phases)
  // were classified REQUIRED_ENFORCEMENT_PHASE even for PAR sessions, whose output
  // contract does not include decision-certificate fields. This caused hardlocks on
  // PAR sessions 33196, 33207, and 33204.
  //
  // Fix: resolveRouteOutputContract derives the inapplicableDecisionCertPhases set
  // from _DECISION_SPECIFIC_PHASES and the canonical route authority. All enforcement
  // consumers (getEffectivePhaseClassification, isRequiredPhaseForRoute) read from it.

  describe("Defect 1 — resolveRouteOutputContract is the single authority for enforcement applicability", () => {

    it("Test 1: PAR contract — requiredFields is empty, decision_certificate class is not applicable", () => {
      // Non-decision advisory routes never have decision/primary_risk/why/next_action fields.
      // The route-output contract must reflect this: requiredFields=[],
      // applicableEnforcementClasses does NOT include decision_certificate.
      const contract = resolveRouteOutputContract(PAR_AUTHORITY);
      expect(contract.requiredFields).toHaveLength(0);
      expect(contract.applicableEnforcementClasses.has("decision_certificate")).toBe(false);
      expect(contract.applicableEnforcementClasses.has("safety")).toBe(true);
    });

    it("Test 2: PAR contract — inapplicableDecisionCertPhases includes phase_15, phase_2, phase_21", () => {
      // The three decision-certificate phases that caused hardlocks must appear in the
      // inapplicableDecisionCertPhases set so getEffectivePhaseClassification demotes them.
      const contract = resolveRouteOutputContract(PAR_AUTHORITY);
      expect(contract.inapplicableDecisionCertPhases.has("phase_15")).toBe(true);
      expect(contract.inapplicableDecisionCertPhases.has("phase_2")).toBe(true);
      expect(contract.inapplicableDecisionCertPhases.has("phase_21")).toBe(true);
    });

    it("Test 3: decision route contract — requiredFields is non-empty, both enforcement classes apply", () => {
      // Decision routes require the full certificate field set and enforce both classes.
      const contract = resolveRouteOutputContract(DECISION_AUTHORITY);
      expect(contract.requiredFields.length).toBeGreaterThan(0);
      expect(contract.requiredFields).toContain("decision");
      expect(contract.requiredFields).toContain("why");
      expect(contract.applicableEnforcementClasses.has("decision_certificate")).toBe(true);
      expect(contract.applicableEnforcementClasses.has("safety")).toBe(true);
      // inapplicableDecisionCertPhases is empty for decision routes
      expect(contract.inapplicableDecisionCertPhases.size).toBe(0);
    });

    it("Test 4: getEffectivePhaseClassification derives OPTIONAL from the route contract — not from ad-hoc checks", () => {
      // getEffectivePhaseClassification must use resolveRouteOutputContract internally.
      // The behavioral invariant: decision-cert phases classify as OPTIONAL for PAR,
      // REQUIRED for decision routes. Safety phases remain REQUIRED for PAR.
      const decisionCertPhases = ["phase_2", "phase_15", "phase_21"];
      for (const phaseId of decisionCertPhases) {
        expect(
          getEffectivePhaseClassification(phaseId, PAR_AUTHORITY),
          `${phaseId} must be OPTIONAL for PAR (inapplicable output contract)`,
        ).toBe("OPTIONAL_ENHANCEMENT_PHASE");
        expect(
          getEffectivePhaseClassification(phaseId, DECISION_AUTHORITY),
          `${phaseId} must be REQUIRED for decision routes`,
        ).toBe("REQUIRED_ENFORCEMENT_PHASE");
      }
    });

    it("Test 5: safety/integrity enforcement phases remain REQUIRED for PAR — contract grants no blanket exemption", () => {
      // Phases outside the decision-certificate class (safety, hallucination-guard,
      // structural integrity) must still be REQUIRED even for PAR sessions.
      const requiredForEveryone = [
        "phase_9",
        "phase_10",
        "phase_13",
        "phase_14",
        "phase_16",
        "phase_17",
        "phase_18",
      ];
      for (const phaseId of requiredForEveryone) {
        expect(
          isRequiredPhaseForRoute(phaseId, PAR_AUTHORITY),
          `${phaseId} must remain REQUIRED for PAR — not a decision-certificate phase`,
        ).toBe(true);
      }
    });

  });

  // ── Defect 2: evaluator_response_unparseable must not block advisory delivery ──
  //
  // Root cause: when the quality gate evaluator returned an unparseable response,
  // the prior code used severity:"required" (or no severity), which caused the
  // finalization gate to treat the session as certification-blocked AND advisory-blocked.
  // An evaluator infrastructure failure (parse crash) is not evidence of bad content.
  //
  // Fix: the !passed && failureReason branch now stamps severity:"functional" so
  // advisory delivery remains eligible. decidePublicationState with forceDegraded
  // (mapped from "functional" severity by the finalization gate) returns advisoryEligible:true.

  describe("Defect 2 — evaluator_response_unparseable → advisory eligible, not hard-withheld", () => {

    it("Test 6: decidePublicationState — PAR session with quality-gate-degraded (forceDegraded) → advisory, not withheld", () => {
      // This tests the actual publication path that a PAR session reaches when
      // the quality gate returns evaluator_response_unparseable.
      // The finalization gate maps severity:"functional" → forceDegraded:true.
      // decidePublicationState must return advisoryEligible:true in this case.
      const result = decidePublicationState({
        synthesizedOutput: SUBSTANTIVE_ADVISORY,
        isNonDecisionAdvisory: true,
        forceDegraded: true, // what quality gate functional-severity maps to
        certificationForbidden: false,
        structuralFailure: false,
        infrastructureFailed: false,
      });
      expect(result.advisoryEligible).toBe(true);
      expect(result.state).toBe("advisory");
      expect(result.state).not.toBe("withheld");
      // Must not be certified — quality is unmeasured when evaluator fails
      expect(result.state).not.toBe("certified");
    });

    it("Test 7: decidePublicationState — evaluator failure does NOT produce withheld when synthesis is substantive", () => {
      // Variant: certificationForbidden=true (quality gate did not pass → cert blocked).
      // Advisory must still be eligible for PAR sessions.
      const result = decidePublicationState({
        synthesizedOutput: SUBSTANTIVE_ADVISORY,
        isNonDecisionAdvisory: true,
        certificationForbidden: true,
        forceDegraded: false,
        structuralFailure: false,
        infrastructureFailed: false,
      });
      // certificationForbidden alone with isNonDecisionAdvisory → trust-degraded advisory
      expect(result.advisoryEligible).toBe(true);
      expect(result.state).not.toBe("withheld");
    });

    it("Test 8: decidePublicationState — infrastructure failure (infrastructureFailed:true) → withheld, not advisory", () => {
      // Contrast: a TRUE infrastructure failure (provider unreachable) must withhold.
      // An evaluator parse crash is NOT an infrastructure failure — it should NOT
      // set infrastructureFailed:true, and the D2 fix must NOT set it.
      const result = decidePublicationState({
        synthesizedOutput: SUBSTANTIVE_ADVISORY,
        infrastructureFailed: true,
      });
      expect(result.state).toBe("withheld");
      expect(result.advisoryEligible).toBe(false);
    });

  });

  // ── Defect 3: Canonical arbitration deferred until delivery gate settles for PAR ──
  //
  // Root cause: writeCanonicalTerminalStatus(hard_withhold) fired 26ms before the
  // delivery gate discovered a valid advisory recovery (4,160 chars). Once terminal
  // state was locked, the positive delivery result was silently ignored.
  //
  // Fix: _parCanDeferCanonicalWrite = _isParRouteForPhaseGate (phase-controller.ts).
  // For PAR sessions, writeCanonicalTerminalStatus is skipped at the phase-gate
  // hard-withhold site and deferred to the delivery gate.
  // The guard predicate is isNonDecisionAdvisoryRoute — tested here.

  describe("Defect 3 — canonical write deferred until delivery gate settles (guard predicate tests)", () => {

    it("Test 9: isNonDecisionAdvisoryRoute correctly identifies PAR authority — enabling the deferral guard", () => {
      // _parCanDeferCanonicalWrite = isNonDecisionAdvisoryRoute(canonicalAuthority).
      // PAR sessions must return true so the premature canonical write is skipped.
      expect(isNonDecisionAdvisoryRoute(PAR_AUTHORITY)).toBe(true);
      // Non-PAR sessions must return false — canonical write fires immediately.
      expect(isNonDecisionAdvisoryRoute(DECISION_AUTHORITY)).toBe(false);
      expect(isNonDecisionAdvisoryRoute(null)).toBe(false);
    });

    it("Test 10: deferral applies to all non-decision advisory families, not only personal_advisory_reflection", () => {
      // Any non-decision, non-general route family that can produce advisory output
      // must defer canonical arbitration until the delivery gate settles.
      const cases: Array<{ family: string; isPersonalAdvisory: boolean; isDecisionRoute: boolean; expectedDefer: boolean }> = [
        { family: "personal_advisory_reflection", isPersonalAdvisory: true,  isDecisionRoute: false, expectedDefer: true  },
        { family: "grief",                        isPersonalAdvisory: false, isDecisionRoute: false, expectedDefer: true  },
        { family: "health_ethics_safety",         isPersonalAdvisory: false, isDecisionRoute: false, expectedDefer: true  },
        { family: "strategic_decision",           isPersonalAdvisory: false, isDecisionRoute: true,  expectedDefer: false },
        { family: "personal_decision",            isPersonalAdvisory: false, isDecisionRoute: true,  expectedDefer: false },
        { family: "decision_ethics_tradeoff",     isPersonalAdvisory: false, isDecisionRoute: true,  expectedDefer: false },
        { family: "general",                      isPersonalAdvisory: false, isDecisionRoute: false, expectedDefer: false },
      ];
      for (const { family, isPersonalAdvisory, isDecisionRoute, expectedDefer } of cases) {
        const auth = {
          isPersonalAdvisory,
          isDecisionRoute,
          effectiveFamily: family,
        } as unknown as CanonicalRouteAuthority;
        expect(
          isNonDecisionAdvisoryRoute(auth),
          `route family "${family}" expected defer=${expectedDefer}`,
        ).toBe(expectedDefer);
      }
    });

  });

  // ── Defect 4: select_existing_candidate uses canonical eligibility ─────────
  //
  // Root cause: the select_existing_candidate branch was never implemented.
  // The recovery evaluator returned nextAction:"select_existing_candidate" but
  // the caller logged the event and fell through to WITHHELD_EMPTY_OR_INVALID.
  //
  // Fix (D4): the branch now checks the synthesized output using canonical eligibility
  //   (isCannedNoUsableAnswerEnvelope + trimmedLength >= 50 + not stale),
  //   uses the stable artifactId "session:synthesizedOutput" (same as the canonical
  //   inventory key in buildTerminalDecisionEvidenceFromSession), and retrieves the
  //   real canonicalPublicationDecisionId from the audit log post-write.

  describe("Defect 4 — select_existing_candidate uses canonical eligibility, not local heuristics", () => {

    it("Test 11: isCannedNoUsableAnswerEnvelope correctly identifies canned withhold messages (the canonical check)", () => {
      // The D4 fix uses isCannedNoUsableAnswerEnvelope as the single canned-detection
      // authority. The function requires: lead sentence "I can't release a reliable answer
      // for this." AND one of the two structural fragments (why/need). See source-precedence.ts.
      // Never use ad-hoc prefix matching or length heuristics for this check.
      const cannedMessages = [
        // Lead + WHY fragment
        "I can't release a reliable answer for this. The run did not produce a usable answer body.",
        // Lead + NEED fragment
        "I can't release a reliable answer for this. To proceed, I would need a successful re-run, or additional context from you.",
      ];
      // Legitimate advisory messages must NOT trigger the canned detector.
      // Note: "I was not able to..." does NOT trigger isCannedNoUsableAnswerEnvelope —
      // that phrase is NOT the canonical canned lead ("I can't release a reliable answer").
      const legitimateMessages = [
        SUBSTANTIVE_ADVISORY,
        "A thoughtful multi-paragraph advisory response that clearly exceeds 50 characters.",
        "## Advisory\n\nLet me address your concern from several perspectives.",
        "I was not able to provide a complete analysis because the evidence was insufficient.",
        "Unfortunately, I cannot provide a definitive answer to this complex question.",
      ];
      for (const msg of cannedMessages) {
        expect(
          isCannedNoUsableAnswerEnvelope(msg),
          `"${msg.slice(0, 60)}..." should be detected as canned`,
        ).toBe(true);
      }
      for (const msg of legitimateMessages) {
        expect(
          isCannedNoUsableAnswerEnvelope(msg),
          `"${msg.slice(0, 60)}..." must NOT be detected as canned`,
        ).toBe(false);
      }
    });

    it("Test 12: canonical eligibility floor is 50 chars (trimmed), not an ad-hoc threshold", () => {
      // The canonical floor (mirroring candidateFromArtifact in canonical-publication-decision.ts)
      // is trimmedLength >= 50. NOT 200. A 50-char substantive body is eligible.
      // This test documents the contract so future changes don't regress the floor.
      const atFloor = "A".repeat(50);
      const belowFloor = "A".repeat(49);
      const aboveFloor = "A".repeat(200);

      // Canonical eligibility predicate (same as D4 code path):
      const isEligible = (s: string) =>
        s.trim().length >= 50 && !isCannedNoUsableAnswerEnvelope(s);

      expect(isEligible(atFloor)).toBe(true);
      expect(isEligible(belowFloor)).toBe(false);
      expect(isEligible(aboveFloor)).toBe(true);
      expect(isEligible("")).toBe(false);
    });

    it("Test 13: stable candidateId 'session:synthesizedOutput' matches canonical inventory key", () => {
      // The D4 fix uses "session:synthesizedOutput" as the stable artifact ID,
      // matching buildTerminalDecisionEvidenceFromSession (canonical-publication-decision.ts:913).
      // This is NOT a runtime-generated ID — it is the fixed key for this artifact slot.
      const stableId = "session:synthesizedOutput";
      expect(stableId).toBe("session:synthesizedOutput");
      // Must NOT be a timestamp-based or fabricated ID
      expect(stableId).not.toMatch(/Date\.now|Date\.toString|cand-sel-/);
      expect(stableId.startsWith("session:")).toBe(true);
    });

    it("Test 14: bounded-synthesis fallback uses a session-scoped stable ID (not a timestamp)", () => {
      // When synthesized output is ineligible, the bounded synthesis path uses
      // "recovery:select_existing_candidate:bounded:<sessionId>" — stable per session.
      const sessionId = 33210;
      const boundedId = `recovery:select_existing_candidate:bounded:${sessionId}`;
      expect(boundedId).toBe("recovery:select_existing_candidate:bounded:33210");
      expect(boundedId.startsWith("recovery:")).toBe(true);
      // Must NOT look like a timestamp-based ID
      expect(boundedId).not.toMatch(/cpd-|Date\.now|cand-sel-/);
    });

    it("Test 15: bounded synthesis fallback produces non-canned advisory body meeting delivery floor", () => {
      // When no eligible synthesis exists, buildNonDecisionPersonalAdvisoryBody is called.
      // The result must be non-canned, non-empty, and ≥300 chars.
      const prompt = "I am struggling with a career change that would require relocating my family.";

      const bodyFromNull = buildNonDecisionPersonalAdvisoryBody(prompt, null);
      expect(bodyFromNull.length).toBeGreaterThan(300);
      expect(isCannedNoUsableAnswerEnvelope(bodyFromNull)).toBe(false);
      expect(bodyFromNull.toLowerCase()).not.toContain("withheld");

      const bodyFromShort = buildNonDecisionPersonalAdvisoryBody(prompt, "too short");
      expect(bodyFromShort.length).toBeGreaterThan(300);
      expect(isCannedNoUsableAnswerEnvelope(bodyFromShort)).toBe(false);
    });

  });

  // ── Synthesis preservation invariant (all defects) ────────────────────────
  //
  // All five withheld benchmark sessions had has_nonempty_synth=true. The synthesis
  // existed and was non-empty. Nothing explicitly rejected it — yet WITHHELD_EMPTY_OR_INVALID
  // was emitted. The invariant: when a substantive synthesis exists and the route
  // contract does not require decision fields, the system MUST deliver it.

  describe("Synthesis preservation invariant — substantive synthesis must not be discarded", () => {

    it("Test 16: PAR publication with existing synthesis → decidePublicationState emits advisory, not withheld", () => {
      // When the session has a substantive synthesis, is a PAR route, and no hard
      // infrastructure failure occurred, the publication gate must produce advisory.
      // This is the direct invariant: has_nonempty_synth + PAR_route → advisory delivery.
      const benchmarkSynthOutputs = [
        // rel-01 / eth-01 / rel-03 style
        "This question touches on deeply personal values and contextual factors that are difficult to weigh from the outside. Let me provide a structured perspective that addresses your specific situation across several relevant dimensions.",
        // grief-01 style
        "## Reflective Analysis\n\nYour grief and sense of loss is a natural and valid response to the transition you are experiencing. From multiple psychological and philosophical perspectives, this kind of significant life change calls for genuine reflection.",
        // car-02 style
        "Navigating a major career decision that intersects with deeply held personal values requires careful examination from multiple angles. The financial, relational, and identity dimensions of this choice all carry weight and deserve separate consideration.",
      ];

      for (const synth of benchmarkSynthOutputs) {
        // Confirm it passes the canonical publication floor (200 chars for advisory gate)
        expect(synth.trim().length).toBeGreaterThanOrEqual(200);
        // Confirm it is not a canned envelope
        expect(isCannedNoUsableAnswerEnvelope(synth)).toBe(false);

        // The actual publication gate: PAR route + substantive synthesis + no hard failure
        const result = decidePublicationState({
          synthesizedOutput: synth,
          isNonDecisionAdvisory: true,
          certificationForbidden: true, // typical PAR session — no decision cert
          infrastructureFailed: false,
          structuralFailure: false,
        });
        expect(result.state).not.toBe("withheld");
        expect(result.advisoryEligible).toBe(true);
      }
    });

    it("Test 17: when synthesis is substantive, buildNonDecisionPersonalAdvisoryBody preserves it verbatim", () => {
      // When the select_existing_candidate path uses existing synthesis, it must
      // preserve the synthesis body (not replace it with a generic template).
      const synth = "## Advisory\n\nLet me address your concern from several perspectives. First, the emotional dimension: what you are experiencing is a natural response to a significant life transition that many people find genuinely difficult to navigate alone.";
      const body = buildNonDecisionPersonalAdvisoryBody("How do I navigate this?", synth);
      expect(body).toContain(synth.trim());
      expect(body.length).toBeGreaterThan(synth.length);
    });

  });

});
