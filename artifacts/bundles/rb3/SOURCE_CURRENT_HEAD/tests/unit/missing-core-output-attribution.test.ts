/**
 * Task #1231 — `WITHHELD_MISSING_CORE_OUTPUT` attribution invariant.
 *
 * Pins the contract that every persisted record whose
 * `publicationReasonCode === "WITHHELD_MISSING_CORE_OUTPUT"` MUST carry a
 * non-null `synthesisFailureClass` once the `phase-controller.ts` mirror
 * patches run. The 9/9 live withholds captured in
 * `.local/qa/task1226-live-v2/_orchestrator.json` reached the legacy
 * gate-fail path without the synthesizer's candidate-contract validator
 * ever running, so `synthesisFailureClass` was null for all of them.
 *
 * The fix routes every WITHHELD_MISSING_CORE_OUTPUT mirror through
 * `deriveMissingCoreOutputAttribution`. This regression suite locks:
 *
 *   - the helper is a no-op for any other reason code,
 *   - the helper preserves an upstream class (idempotent — never
 *     overwrites the synthesizer's own attribution),
 *   - each non-synthesis exit shape (empty body, trivially short body,
 *     R6 core-fields-missing on substantive body, fail-closed canonical
 *     resolver unavailable) yields a non-null class with a usable
 *     `synthesisFailureDetail`, and
 *   - the live-evidence shape from the task #1226 capture (empty body,
 *     `synthValidationState === "not_evaluated"`) — the exact input that
 *     produced 9/9 null-class withholds — now derives a non-null class.
 *
 * Coverage discipline: the helper is the single attribution surface used
 * by all 3 mirror sites (gate-fail, fail-closed, certified-path receipt).
 * Pinning the helper alongside a representative live-evidence shape gives
 * us the "fails before / passes after" guarantee without coupling the
 * test to phase-controller's deep call graph.
 */

import { describe, it, expect } from "vitest";
import {
  deriveMissingCoreOutputAttribution,
  isSynthesisFailureClass,
  SYNTHESIS_FAILURE_CLASSES,
} from "@shared/synthesis-failure";

describe("Task #1231 — deriveMissingCoreOutputAttribution", () => {
  describe("scope discipline", () => {
    it("returns null for any reason code other than WITHHELD_MISSING_CORE_OUTPUT", () => {
      const codes = [
        "WITHHELD_OTHER",
        "WITHHELD_EMPTY_OR_INVALID",
        "WITHHELD_INFRASTRUCTURE",
        "WITHHELD_DECISION_ENFORCEMENT",
        "WITHHELD_CROSS_PHASE_CONTRADICTION",
        "WITHHELD_SAFETY_REFUSAL",
        "ADVISORY_R6_FIELD_PROJECTION_GAP",
        "ADVISORY_AMBIGUITY_ROUTED",
        "PUBLISHED",
        null,
        undefined,
        "",
      ];
      for (const code of codes) {
        const result = deriveMissingCoreOutputAttribution({
          publicationReasonCode: code as string | null | undefined,
          existingSynthesisFailureClass: null,
          synthValidationState: "not_evaluated",
          synthesizedOutput: null,
        });
        expect(result, `reasonCode=${String(code)}`).toBeNull();
      }
    });

    it("returns null when an upstream class is already attached (idempotent)", () => {
      for (const upstream of SYNTHESIS_FAILURE_CLASSES) {
        const result = deriveMissingCoreOutputAttribution({
          publicationReasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
          existingSynthesisFailureClass: upstream,
          synthValidationState: "not_evaluated",
          synthesizedOutput: null,
        });
        expect(result, `existingClass=${upstream}`).toBeNull();
      }
    });

    it("treats empty-string existing class as missing (still derives)", () => {
      const result = deriveMissingCoreOutputAttribution({
        publicationReasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
        existingSynthesisFailureClass: "",
        synthValidationState: "not_evaluated",
        synthesizedOutput: null,
      });
      expect(result).not.toBeNull();
      expect(result!.synthesisFailureClass).toBe("candidate_generation_empty");
    });
  });

  describe("derivation branches", () => {
    it("R6 core-fields-missing → structural_candidate_invalid", () => {
      const result = deriveMissingCoreOutputAttribution({
        publicationReasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
        existingSynthesisFailureClass: null,
        synthValidationState: "core_fields_missing",
        synthesizedOutput:
          "Long substantive analysis body that satisfies the substantive-output check ".repeat(10),
      });
      expect(result).not.toBeNull();
      expect(result!.synthesisFailureClass).toBe("structural_candidate_invalid");
      expect(result!.synthesisFailureDetail).toMatch(/core decision fields/i);
    });

    it("empty synthesized output → candidate_generation_empty", () => {
      for (const body of [null, undefined, "", "   ", "\n\t\n"]) {
        const result = deriveMissingCoreOutputAttribution({
          publicationReasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
          existingSynthesisFailureClass: null,
          synthValidationState: "not_evaluated",
          synthesizedOutput: body as string | null | undefined,
        });
        expect(result, `body=${JSON.stringify(body)}`).not.toBeNull();
        expect(result!.synthesisFailureClass).toBe("candidate_generation_empty");
        expect(result!.synthesisFailureDetail).toMatch(/absent or empty/i);
      }
    });

    it("trivially short synthesized output (<200) → candidate_generation_empty", () => {
      const shortBody = "x".repeat(150);
      const result = deriveMissingCoreOutputAttribution({
        publicationReasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
        existingSynthesisFailureClass: null,
        synthValidationState: "not_evaluated",
        synthesizedOutput: shortBody,
      });
      expect(result).not.toBeNull();
      expect(result!.synthesisFailureClass).toBe("candidate_generation_empty");
      expect(result!.synthesisFailureDetail).toMatch(/length=150/);
    });

    it("substantive body with non-core-fields validation state → structural_candidate_invalid", () => {
      const longBody = "y".repeat(800);
      for (const synthState of ["not_evaluated", "fail", null, undefined]) {
        const result = deriveMissingCoreOutputAttribution({
          publicationReasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
          existingSynthesisFailureClass: null,
          synthValidationState: synthState as string | null | undefined,
          synthesizedOutput: longBody,
        });
        expect(result, `synthState=${String(synthState)}`).not.toBeNull();
        expect(result!.synthesisFailureClass).toBe("structural_candidate_invalid");
        expect(result!.synthesisFailureDetail).toMatch(/length=800/);
      }
    });

    it("every derived class is a recognised SynthesisFailureClass", () => {
      const probes = [
        { synthValidationState: "core_fields_missing", synthesizedOutput: "abc".repeat(100) },
        { synthValidationState: "not_evaluated", synthesizedOutput: "" },
        { synthValidationState: "not_evaluated", synthesizedOutput: "x".repeat(50) },
        { synthValidationState: "fail", synthesizedOutput: "z".repeat(900) },
      ] as const;
      for (const p of probes) {
        const result = deriveMissingCoreOutputAttribution({
          publicationReasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
          existingSynthesisFailureClass: null,
          synthValidationState: p.synthValidationState,
          synthesizedOutput: p.synthesizedOutput,
        });
        expect(result).not.toBeNull();
        expect(isSynthesisFailureClass(result!.synthesisFailureClass)).toBe(true);
        expect(result!.synthesisFailureDetail.length).toBeGreaterThan(0);
      }
    });
  });

  describe("live-evidence regression (task #1226 capture shape)", () => {
    /*
     * Sessions 113 / 115 / 116 (and 6 others — 9/9 total) in
     * `.local/qa/task1226-live-v2/_orchestrator.json` show:
     *   publicationReasonCode      = "WITHHELD_MISSING_CORE_OUTPUT"
     *   synthValidationState       = "not_evaluated"
     *   deliveryGateFailureReason  = "...synthesized output is empty or structurally corrupt"
     *   deliveryState              = "failed_structural"
     *   synthesizedOutput (snapshot length) = null
     *   synthesisFailureClass      = null   ← INVARIANT VIOLATED (task #1231)
     *
     * Before this task, the gate-fail mirror at phase-controller.ts wrote
     * `publicationReasonCode` into AI without any class. This fixture
     * pins the input shape and asserts the helper now produces a non-null
     * class so the mirror patch can spread it back into AI.
     */
    it("matches the captured null-class shape and now derives a non-null class", () => {
      const result = deriveMissingCoreOutputAttribution({
        publicationReasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
        existingSynthesisFailureClass: null,
        synthValidationState: "not_evaluated",
        synthesizedOutput: null,
      });
      expect(result).not.toBeNull();
      expect(result!.synthesisFailureClass).toBe("candidate_generation_empty");
      expect(isSynthesisFailureClass(result!.synthesisFailureClass)).toBe(true);
      expect(result!.synthesisFailureDetail).toMatch(/WITHHELD_MISSING_CORE_OUTPUT/);
    });

    it("is no-op when the synthesizer already attached a class (synthesis-time path unchanged)", () => {
      // Mirrors the synth-side mirror at phase-controller.ts:2527 — when
      // synthesis itself classed the failure, the downstream gate-fail
      // mirror MUST NOT overwrite it.
      const result = deriveMissingCoreOutputAttribution({
        publicationReasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
        existingSynthesisFailureClass: "boilerplate_abstain_generated",
        synthValidationState: "not_evaluated",
        synthesizedOutput: null,
      });
      expect(result).toBeNull();
    });
  });
});
