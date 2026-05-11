import { vi, describe, it, expect, beforeEach } from "vitest";
import {
  buildPhaseDegradation,
  hasRequiredPhaseDegradation,
  getRequiredFallenBackLayers,
  getRequiredPhaseDegradations,
  REQUIRED_ENFORCEMENT_LAYERS,
} from "../../server/lib/runtime/phase-degradation-tracker";
import type { PhaseDegradation } from "../../shared/canonical-types";

describe("synthesis degradation mock fix (#723)", () => {
  describe("degradation during synthesis — synthesizer fallback paths", () => {
    it("uncertainty-fallback degradation is marked as required", () => {
      const d = buildPhaseDegradation({
        layer: "final-answer-synthesizer.uncertainty-fallback",
        reason: "synthesis budget exhausted, uncertainty fallback used",
        phaseId: "phase_07",
      });
      expect(d.severity).toBe("required");
      expect(REQUIRED_ENFORCEMENT_LAYERS.has(d.layer)).toBe(true);
    });

    it("failsafe degradation is marked as required", () => {
      const d = buildPhaseDegradation({
        layer: "final-answer-synthesizer.failsafe",
        reason: "all synthesis rungs failed, failsafe output generated",
        phaseId: "phase_07",
      });
      expect(d.severity).toBe("required");
      expect(REQUIRED_ENFORCEMENT_LAYERS.has(d.layer)).toBe(true);
    });

    it("synthesis degradation downgrades run from certified to degraded", () => {
      const degradations: PhaseDegradation[] = [
        buildPhaseDegradation({
          layer: "final-answer-synthesizer.uncertainty-fallback",
          reason: "synthesis budget exhausted",
          severity: "required",
        }),
      ];
      const ai: Record<string, unknown> = { phaseDegradations: degradations };
      expect(hasRequiredPhaseDegradation(ai)).toBe(true);
      const layers = getRequiredFallenBackLayers(ai);
      expect(layers).toContain("final-answer-synthesizer.uncertainty-fallback");
    });

    it("multiple synthesis degradations are tracked independently", () => {
      const degradations: PhaseDegradation[] = [
        buildPhaseDegradation({
          layer: "final-answer-synthesizer.uncertainty-fallback",
          reason: "first fallback",
          severity: "required",
        }),
        buildPhaseDegradation({
          layer: "final-answer-synthesizer.failsafe",
          reason: "second fallback",
          severity: "required",
        }),
      ];
      const ai: Record<string, unknown> = { phaseDegradations: degradations };
      expect(hasRequiredPhaseDegradation(ai)).toBe(true);
      const layers = getRequiredFallenBackLayers(ai);
      expect(layers).toHaveLength(2);
      expect(layers).toContain("final-answer-synthesizer.uncertainty-fallback");
      expect(layers).toContain("final-answer-synthesizer.failsafe");
    });
  });

  describe("non-synthesis degradation during mocked tests", () => {
    it("semantic-verifier degradation tracked independently of synthesis", () => {
      const d = buildPhaseDegradation({
        layer: "semantic-verifier.verification",
        reason: "verifier LLM timeout",
        severity: "required",
        phaseId: "phase_03",
      });
      expect(d.layer).toBe("semantic-verifier.verification");
      expect(d.severity).toBe("required");
    });

    it("ADES fail-open degradation tracked correctly", () => {
      const d = buildPhaseDegradation({
        layer: "absolute-decision-enforcer.fail-open",
        reason: "ADES internal error caught, enforcement bypassed",
        severity: "required",
      });
      expect(d.severity).toBe("required");
      expect(REQUIRED_ENFORCEMENT_LAYERS.has(d.layer)).toBe(true);
    });
  });

  describe("canonical mock response compatibility — no false degradation (#723)", () => {
    it("clean session with no degradations is certified-eligible", () => {
      const ai: Record<string, unknown> = {
        phaseDegradations: [],
      };
      expect(hasRequiredPhaseDegradation(ai)).toBe(false);
      expect(getRequiredPhaseDegradations(ai)).toHaveLength(0);
      expect(getRequiredFallenBackLayers(ai)).toHaveLength(0);
    });

    it("session with only optional degradations from mock infrastructure remains certified", () => {
      const ai: Record<string, unknown> = {
        phaseDegradations: [
          buildPhaseDegradation({ layer: "telemetry.timing", reason: "mock slow response", severity: "optional" }),
          buildPhaseDegradation({ layer: "tone-classifier.hint", reason: "mock tone hint missed", severity: "optional" }),
          buildPhaseDegradation({ layer: "cache.miss", reason: "mock cache miss", severity: "optional" }),
        ],
      };
      expect(hasRequiredPhaseDegradation(ai)).toBe(false);
    });

    it("synthesis layer degradation during mocked test triggers downgrade even when other phases pass", () => {
      const ai: Record<string, unknown> = {
        phaseDegradations: [
          buildPhaseDegradation({ layer: "telemetry.timing", reason: "mock slow response", severity: "optional" }),
          buildPhaseDegradation({
            layer: "final-answer-synthesizer.uncertainty-fallback",
            reason: "mock synthesis fallback triggered",
            severity: "required",
          }),
        ],
      };
      expect(hasRequiredPhaseDegradation(ai)).toBe(true);
      const layers = getRequiredFallenBackLayers(ai);
      expect(layers).toHaveLength(1);
      expect(layers[0]).toBe("final-answer-synthesizer.uncertainty-fallback");
    });

    it("all canonical synthesis degradation layers are present in REQUIRED_ENFORCEMENT_LAYERS", () => {
      const synthesisLayers = [
        "final-answer-synthesizer.uncertainty-fallback",
        "final-answer-synthesizer.failsafe",
      ];
      for (const layer of synthesisLayers) {
        expect(
          REQUIRED_ENFORCEMENT_LAYERS.has(layer),
          `${layer} must be in REQUIRED_ENFORCEMENT_LAYERS`,
        ).toBe(true);
      }
    });

    it("all canonical enforcement degradation layers are present in REQUIRED_ENFORCEMENT_LAYERS", () => {
      const enforcementLayers = [
        "semantic-verifier.verification",
        "absolute-decision-enforcer.fail-open",
        "retry-manager.exhausted-best-available",
        "evidence-grounding.fallback",
      ];
      for (const layer of enforcementLayers) {
        expect(
          REQUIRED_ENFORCEMENT_LAYERS.has(layer),
          `${layer} must be in REQUIRED_ENFORCEMENT_LAYERS`,
        ).toBe(true);
      }
    });
  });

  describe("degradation envelope integrity under mocked conditions", () => {
    it("timestamp is always a recent number", () => {
      const before = Date.now();
      const d = buildPhaseDegradation({
        layer: "final-answer-synthesizer.uncertainty-fallback",
        reason: "test",
      });
      const after = Date.now();
      expect(d.timestamp).toBeGreaterThanOrEqual(before);
      expect(d.timestamp).toBeLessThanOrEqual(after);
    });

    it("layer is truncated to max length", () => {
      const longLayer = "x".repeat(100);
      const d = buildPhaseDegradation({ layer: longLayer, reason: "test" });
      expect(d.layer.length).toBeLessThanOrEqual(80);
    });

    it("reason is sanitized", () => {
      const d = buildPhaseDegradation({
        layer: "test-layer",
        reason: "Error at /home/runner/workspace/server/lib/foo.ts:42:10",
      });
      expect(d.reason).not.toContain("/home/runner");
    });

    it("phaseId defaults to null", () => {
      const d = buildPhaseDegradation({ layer: "test-layer", reason: "test" });
      expect(d.phaseId).toBeNull();
    });

    it("used defaults to true", () => {
      const d = buildPhaseDegradation({ layer: "test-layer", reason: "test" });
      expect(d.used).toBe(true);
    });
  });
});
