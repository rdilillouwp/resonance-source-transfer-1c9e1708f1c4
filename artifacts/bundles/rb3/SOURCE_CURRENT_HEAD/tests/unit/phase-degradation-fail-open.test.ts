import { describe, it, expect } from "vitest";
import {
  buildPhaseDegradation,
  hasRequiredPhaseDegradation,
  getRequiredPhaseDegradations,
  getRequiredFallenBackLayers,
  summarizeDegradationsForUser,
  sanitizeDegradationReason,
  REQUIRED_ENFORCEMENT_LAYERS,
} from "../../server/lib/runtime/phase-degradation-tracker";
import type { PhaseDegradation } from "../../shared/canonical-types";

describe("fail-open path coverage (#791)", () => {
  describe("REQUIRED_ENFORCEMENT_LAYERS completeness", () => {
    it("includes semantic-verifier layer", () => {
      expect(REQUIRED_ENFORCEMENT_LAYERS.has("semantic-verifier.verification")).toBe(true);
    });

    it("includes retry-manager exhausted layer", () => {
      expect(REQUIRED_ENFORCEMENT_LAYERS.has("retry-manager.exhausted-best-available")).toBe(true);
    });

    it("includes ADES fail-open layer", () => {
      expect(REQUIRED_ENFORCEMENT_LAYERS.has("absolute-decision-enforcer.fail-open")).toBe(true);
    });

    it("includes terminal-truth-snapshot fallback layer", () => {
      expect(REQUIRED_ENFORCEMENT_LAYERS.has("terminal-truth-snapshot.fallback")).toBe(true);
    });

    it("includes phase-controller quality-gate layer", () => {
      expect(REQUIRED_ENFORCEMENT_LAYERS.has("phase-controller.quality-gate")).toBe(true);
    });

    it("includes phase-controller constraint-selection layer", () => {
      expect(REQUIRED_ENFORCEMENT_LAYERS.has("phase-controller.constraint-selection")).toBe(true);
    });

    it("includes final-answer-synthesizer uncertainty-fallback layer", () => {
      expect(REQUIRED_ENFORCEMENT_LAYERS.has("final-answer-synthesizer.uncertainty-fallback")).toBe(true);
    });

    it("includes final-answer-synthesizer failsafe layer", () => {
      expect(REQUIRED_ENFORCEMENT_LAYERS.has("final-answer-synthesizer.failsafe")).toBe(true);
    });

    it("includes evidence-grounding fallback layer", () => {
      expect(REQUIRED_ENFORCEMENT_LAYERS.has("evidence-grounding.fallback")).toBe(true);
    });

    it("includes knowledge-confidence fallback layer", () => {
      expect(REQUIRED_ENFORCEMENT_LAYERS.has("knowledge-confidence.fallback")).toBe(true);
    });
  });

  describe("degradation propagation", () => {
    it("multiple degradations across different layers are all tracked", () => {
      const degradations: PhaseDegradation[] = [
        buildPhaseDegradation({
          layer: "semantic-verifier.verification",
          reason: "LLM timeout after 15s",
          severity: "required",
          phaseId: "phase_03",
        }),
        buildPhaseDegradation({
          layer: "retry-manager.exhausted-best-available",
          reason: "retry budget exhausted, accepted best-available output",
          severity: "required",
          phaseId: "phase_05",
        }),
        buildPhaseDegradation({
          layer: "evidence-grounding.fallback",
          reason: "grounding service unavailable",
          severity: "required",
          phaseId: "phase_12",
        }),
      ];

      const ai: Record<string, unknown> = { phaseDegradations: degradations };

      expect(hasRequiredPhaseDegradation(ai)).toBe(true);
      const required = getRequiredPhaseDegradations(ai);
      expect(required).toHaveLength(3);

      const layers = getRequiredFallenBackLayers(ai);
      expect(layers).toContain("semantic-verifier.verification");
      expect(layers).toContain("retry-manager.exhausted-best-available");
      expect(layers).toContain("evidence-grounding.fallback");
    });

    it("optional degradations do not trigger required flag", () => {
      const degradations: PhaseDegradation[] = [
        buildPhaseDegradation({
          layer: "telemetry.timing-capture",
          reason: "metrics push failed",
          severity: "optional",
        }),
      ];
      const ai: Record<string, unknown> = { phaseDegradations: degradations };
      expect(hasRequiredPhaseDegradation(ai)).toBe(false);
    });

    it("mixed required and optional degradations correctly identifies required ones", () => {
      const degradations: PhaseDegradation[] = [
        buildPhaseDegradation({ layer: "telemetry.timing", reason: "slow", severity: "optional" }),
        buildPhaseDegradation({ layer: "absolute-decision-enforcer.fail-open", reason: "ADES internal error", severity: "required" }),
        buildPhaseDegradation({ layer: "tone-classifier.hint", reason: "no hint", severity: "optional" }),
      ];
      const ai: Record<string, unknown> = { phaseDegradations: degradations };
      expect(hasRequiredPhaseDegradation(ai)).toBe(true);
      const required = getRequiredPhaseDegradations(ai);
      expect(required).toHaveLength(1);
      expect(required[0].layer).toBe("absolute-decision-enforcer.fail-open");
    });
  });

  describe("summarizeDegradationsForUser", () => {
    it("produces human-readable summary array for a single degradation", () => {
      const d: PhaseDegradation = buildPhaseDegradation({
        layer: "semantic-verifier.verification",
        reason: "verifier timeout exceeded 15s",
        severity: "required",
        phaseId: "phase_03",
      });
      const summary = summarizeDegradationsForUser([d]);
      expect(Array.isArray(summary)).toBe(true);
      expect(summary.length).toBe(1);
      expect(summary[0]).toContain("semantic-verifier.verification");
      expect(summary[0]).toContain("fell back");
    });

    it("produces summary for multiple degradations", () => {
      const d1: PhaseDegradation = buildPhaseDegradation({
        layer: "retry-manager.exhausted-best-available",
        reason: "budget exhausted",
        severity: "required",
      });
      const d2: PhaseDegradation = buildPhaseDegradation({
        layer: "final-answer-synthesizer.failsafe",
        reason: "synthesis hard failure",
        severity: "required",
      });
      const summary = summarizeDegradationsForUser([d1, d2]);
      expect(summary.length).toBe(2);
    });
  });

  describe("sanitizeDegradationReason", () => {
    it("strips file paths and stack traces", () => {
      const noisy = "Error: timeout\n    at /home/runner/workspace/server/lib/foo.ts:42:10\n    at processTicksAndRejections";
      const clean = sanitizeDegradationReason(noisy);
      expect(clean).not.toContain("/home/runner");
      expect(clean).not.toContain(":42:10");
    });

    it("truncates to max length", () => {
      const long = "x".repeat(500);
      const clean = sanitizeDegradationReason(long);
      expect(clean.length).toBeLessThanOrEqual(240);
    });

    it("returns 'unknown' for empty input", () => {
      expect(sanitizeDegradationReason("")).toBe("unknown");
    });
  });

  describe("buildPhaseDegradation envelope shape", () => {
    it("auto-assigns severity based on REQUIRED_ENFORCEMENT_LAYERS membership", () => {
      const required = buildPhaseDegradation({
        layer: "semantic-verifier.verification",
        reason: "test",
      });
      expect(required.severity).toBe("required");

      const optional = buildPhaseDegradation({
        layer: "telemetry.unknown-layer",
        reason: "test",
      });
      expect(optional.severity).toBe("optional");
    });

    it("has all required fields", () => {
      const d = buildPhaseDegradation({
        layer: "retry-manager.exhausted-best-available",
        reason: "test reason",
        phaseId: "phase_07",
      });
      expect(d.used).toBe(true);
      expect(d.layer).toBe("retry-manager.exhausted-best-available");
      expect(d.reason).toBe("test reason");
      expect(d.phaseId).toBe("phase_07");
      expect(typeof d.timestamp).toBe("number");
      expect(d.severity).toBe("required");
    });
  });
});
