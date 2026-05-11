import { describe, it, expect } from "vitest";
import {
  buildPhaseDegradation,
  hasRequiredPhaseDegradation,
  getRequiredFallenBackLayers,
  getRequiredPhaseDegradations,
  REQUIRED_ENFORCEMENT_LAYERS,
} from "../../server/lib/runtime/phase-degradation-tracker";
import type { PhaseDegradation } from "../../shared/canonical-types";

describe("fallback badge downgrade (#792)", () => {
  describe("certified → degraded downgrade trigger", () => {
    it("session with zero degradations is eligible for certified", () => {
      const ai: Record<string, unknown> = { phaseDegradations: [] };
      expect(hasRequiredPhaseDegradation(ai)).toBe(false);
    });

    it("session with optional-only degradations remains eligible for certified", () => {
      const ai: Record<string, unknown> = {
        phaseDegradations: [
          buildPhaseDegradation({ layer: "telemetry.timing", reason: "slow push", severity: "optional" }),
          buildPhaseDegradation({ layer: "tone-classifier.hint", reason: "hint missed", severity: "optional" }),
        ],
      };
      expect(hasRequiredPhaseDegradation(ai)).toBe(false);
    });

    it("single required degradation forces downgrade", () => {
      const ai: Record<string, unknown> = {
        phaseDegradations: [
          buildPhaseDegradation({
            layer: "semantic-verifier.verification",
            reason: "verifier timeout",
            severity: "required",
            phaseId: "phase_03",
          }),
        ],
      };
      expect(hasRequiredPhaseDegradation(ai)).toBe(true);
      expect(getRequiredFallenBackLayers(ai)).toEqual(["semantic-verifier.verification"]);
    });

    it("multiple required degradations all trigger downgrade", () => {
      const ai: Record<string, unknown> = {
        phaseDegradations: [
          buildPhaseDegradation({ layer: "retry-manager.exhausted-best-available", reason: "budget exhausted", severity: "required" }),
          buildPhaseDegradation({ layer: "evidence-grounding.fallback", reason: "grounding unavailable", severity: "required" }),
          buildPhaseDegradation({ layer: "final-answer-synthesizer.failsafe", reason: "failsafe rung", severity: "required" }),
        ],
      };
      expect(hasRequiredPhaseDegradation(ai)).toBe(true);
      const layers = getRequiredFallenBackLayers(ai);
      expect(layers).toHaveLength(3);
    });
  });

  describe("degradation layer classification", () => {
    it("all REQUIRED_ENFORCEMENT_LAYERS auto-assign required severity", () => {
      for (const layer of REQUIRED_ENFORCEMENT_LAYERS) {
        const d = buildPhaseDegradation({ layer, reason: "test" });
        expect(d.severity).toBe("required");
      }
    });

    it("unknown layers auto-assign optional severity", () => {
      const d = buildPhaseDegradation({ layer: "unknown-new-system.fallback", reason: "test" });
      expect(d.severity).toBe("optional");
    });

    it("explicit severity override takes precedence", () => {
      const d = buildPhaseDegradation({
        layer: "unknown-layer",
        reason: "test",
        severity: "required",
      });
      expect(d.severity).toBe("required");
    });
  });

  describe("edge cases for badge state", () => {
    it("empty phaseDegradations array returns no degradation", () => {
      const ai: Record<string, unknown> = { phaseDegradations: [] };
      expect(hasRequiredPhaseDegradation(ai)).toBe(false);
      expect(getRequiredPhaseDegradations(ai)).toHaveLength(0);
      expect(getRequiredFallenBackLayers(ai)).toHaveLength(0);
    });

    it("missing phaseDegradations field returns no degradation", () => {
      const ai: Record<string, unknown> = {};
      expect(hasRequiredPhaseDegradation(ai)).toBe(false);
    });

    it("duplicate layers are deduplicated in fallen-back list", () => {
      const ai: Record<string, unknown> = {
        phaseDegradations: [
          buildPhaseDegradation({ layer: "semantic-verifier.verification", reason: "first", severity: "required" }),
          buildPhaseDegradation({ layer: "semantic-verifier.verification", reason: "second", severity: "required" }),
        ],
      };
      const layers = getRequiredFallenBackLayers(ai);
      expect(layers).toHaveLength(1);
      expect(layers[0]).toBe("semantic-verifier.verification");
    });
  });
});
