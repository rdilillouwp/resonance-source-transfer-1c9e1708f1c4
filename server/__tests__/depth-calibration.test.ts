import { describe, it, expect } from "vitest";
import {
  runDepthCalibration,
  evaluateExpansionGate,
  evaluateFailSafeEscalation,
} from "../lib/depth-calibration";

describe("Depth Calibration Module", () => {
  describe("runDepthCalibration", () => {
    it("allows 'capital of France' to stay low-depth", () => {
      const result = runDepthCalibration("capital of France");
      expect(result.overrideToFullProtocol).toBe(false);
      expect(result.firedReasons).toHaveLength(0);
    });

    it("allows '2+2' to stay low-depth (no override)", () => {
      const result = runDepthCalibration("2+2");
      expect(result.overrideToFullProtocol).toBe(false);
    });

    it("overrides 'what is entropy' to full protocol", () => {
      const result = runDepthCalibration("what is entropy");
      expect(result.overrideToFullProtocol).toBe(true);
      expect(result.firedReasons.length).toBeGreaterThan(0);
    });

    it("overrides 'what is power' to full protocol due to multi-interpretation", () => {
      const result = runDepthCalibration("what is power");
      expect(result.overrideToFullProtocol).toBe(true);
      expect(result.firedReasons.some(r => r.includes("power") || r.includes("Multi-interpretation") || r.includes("abstract") || r.includes("depth"))).toBe(true);
    });

    describe("abstract/domain-ambiguous terms always escalate", () => {
      const abstractTerms = ["identity", "recursion", "meaning", "belief", "state", "system", "control", "structure"];
      for (const term of abstractTerms) {
        it(`escalates "what is ${term}" to full protocol`, () => {
          const result = runDepthCalibration(`what is ${term}`);
          expect(result.overrideToFullProtocol).toBe(true);
          expect(result.evaluations.abstractDomainAmbiguous.fired).toBe(true);
        });
      }
    });

    it("does not over-process simple factual prompts", () => {
      const simplePrompts = [
        "what is the capital of Japan",
        "how many states in the US",
        "who is the president of France",
        "convert 5 miles to kilometers",
        "define photosynthesis",
      ];
      for (const prompt of simplePrompts) {
        const result = runDepthCalibration(prompt);
        expect(result.overrideToFullProtocol).toBe(false);
      }
    });

    it("returns all six evaluators in the decision", () => {
      const result = runDepthCalibration("hello");
      expect(result.evaluations).toHaveProperty("multiInterpretation");
      expect(result.evaluations).toHaveProperty("abstractDomainAmbiguous");
      expect(result.evaluations).toHaveProperty("hiddenDepthRisk");
      expect(result.evaluations).toHaveProperty("contextSensitivity");
      expect(result.evaluations).toHaveProperty("compressionRisk");
      expect(result.evaluations).toHaveProperty("lowConfidence");
    });

    it("each evaluator returns fired boolean and reason string", () => {
      const result = runDepthCalibration("what is entropy");
      for (const [, eval_] of Object.entries(result.evaluations)) {
        expect(typeof eval_.fired).toBe("boolean");
        expect(typeof eval_.reason).toBe("string");
        expect(eval_.reason.length).toBeGreaterThan(0);
      }
    });
  });

  describe("evaluateExpansionGate", () => {
    it("allows expansion when input has ambiguity signals", () => {
      const result = evaluateExpansionGate(
        "what is the ambiguous meaning of this symbol",
        "The output is straightforward"
      );
      expect(result.allowExpansion).toBe(true);
    });

    it("blocks expansion triggered by model output richness only", () => {
      const result = evaluateExpansionGate(
        "capital of France",
        "Upon closer examination, this reveals a nuanced and sophisticated layered analysis"
      );
      expect(result.allowExpansion).toBe(false);
      expect(result.reason).toContain("output richness");
    });

    it("allows expansion when phase output reveals genuine ambiguity", () => {
      const result = evaluateExpansionGate(
        "simple question",
        "This reveals a contradiction between two competing interpretations"
      );
      expect(result.allowExpansion).toBe(true);
    });

    it("blocks expansion when no signals detected", () => {
      const result = evaluateExpansionGate(
        "capital of France",
        "Paris is the capital"
      );
      expect(result.allowExpansion).toBe(false);
    });

    it("allows expansion for protected-category content in input", () => {
      const result = evaluateExpansionGate(
        "I feel an identity conflict and self-concept tension",
        "Normal output"
      );
      expect(result.allowExpansion).toBe(true);
    });
  });

  describe("evaluateFailSafeEscalation", () => {
    it("escalates when uncertainty is detected in output", () => {
      const result = evaluateFailSafeEscalation(
        "The meaning is uncertain and there are competing interpretations",
        "what is power"
      );
      expect(result.shouldEscalate).toBe(true);
    });

    it("escalates when ambiguity is detected in output", () => {
      const result = evaluateFailSafeEscalation(
        "This concept is ambiguous across multiple domains",
        "simple input"
      );
      expect(result.shouldEscalate).toBe(true);
    });

    it("escalates when protected-category content emerges in output", () => {
      const result = evaluateFailSafeEscalation(
        "This reveals an identity conflict and self-concept tension",
        "simple input"
      );
      expect(result.shouldEscalate).toBe(true);
    });

    it("does not escalate for clean, simple output", () => {
      const result = evaluateFailSafeEscalation(
        "Paris is the capital of France",
        "capital of France"
      );
      expect(result.shouldEscalate).toBe(false);
    });

    it("escalates on contradiction detection", () => {
      const result = evaluateFailSafeEscalation(
        "There is a contradictory relationship between these elements",
        "explain this"
      );
      expect(result.shouldEscalate).toBe(true);
    });
  });

  describe("integration scenarios", () => {
    it("no complex prompt is flattened: 'what is consciousness' escalates", () => {
      const result = runDepthCalibration("what is consciousness");
      expect(result.overrideToFullProtocol).toBe(true);
    });

    it("no complex prompt is flattened: 'explain emergence' escalates", () => {
      const result = runDepthCalibration("explain emergence");
      expect(result.overrideToFullProtocol).toBe(true);
    });

    it("no complex prompt is flattened: 'what is freedom' escalates", () => {
      const result = runDepthCalibration("what is freedom");
      expect(result.overrideToFullProtocol).toBe(true);
    });

    it("no simple prompt becomes over-processed: 'spell Mississippi' stays low-depth", () => {
      const result = runDepthCalibration("spell Mississippi");
      expect(result.overrideToFullProtocol).toBe(false);
    });

    it("no simple prompt becomes over-processed: 'calculate 15 * 3' stays low-depth", () => {
      const result = runDepthCalibration("calculate 15 * 3");
      expect(result.overrideToFullProtocol).toBe(false);
    });

    it("expansion gating: only input-derived signals allow expansion, not output richness", () => {
      const gateBlockedByOutput = evaluateExpansionGate(
        "what is 5+5",
        "This sophisticated analysis reveals intricate and elaborate patterns"
      );
      expect(gateBlockedByOutput.allowExpansion).toBe(false);

      const gateAllowedByInput = evaluateExpansionGate(
        "there is a contradiction in this argument",
        "Simple output"
      );
      expect(gateAllowedByInput.allowExpansion).toBe(true);
    });
  });
});
