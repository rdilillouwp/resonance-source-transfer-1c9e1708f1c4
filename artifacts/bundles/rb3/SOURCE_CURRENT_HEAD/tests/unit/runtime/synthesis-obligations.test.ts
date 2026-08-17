// ═══════════════════════════════════════════════════════════════════════════
// H12 — Synthesis obligations unit tests
//
// Tests for buildSynthesisObligations from synthesis-obligations.ts and
// buildSynthesisObligationDirective from final-answer-synthesizer.ts.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  buildSynthesisObligations,
  type SynthesisObligation,
  type SynthesisObligationType,
} from "../../../server/lib/runtime/synthesis-obligations";
import { buildSynthesisObligationDirective } from "../../../server/lib/runtime/final-answer-synthesizer";

// ─────────────────────────────────────────────────────────────────────────────
// buildSynthesisObligations
// ─────────────────────────────────────────────────────────────────────────────

describe("buildSynthesisObligations", () => {
  it("returns an empty array when no signals are set", () => {
    const result = buildSynthesisObligations({});
    expect(result).toHaveLength(0);
  });

  it("returns correct_false_premise obligation when correctivePremiseRequired=true", () => {
    const result = buildSynthesisObligations({ correctivePremiseRequired: true });
    expect(result).toHaveLength(1);
    const ob = result[0];
    expect(ob.type).toBe("correct_false_premise");
    expect(ob.required).toBe(true);
    expect(ob.id).toBe("correct_false_premise");
    expect(ob.source).toBe("premise_integrity");
    expect(ob.description.length).toBeGreaterThan(10);
  });

  it("returns name_contradiction obligation when contradictionDetected=true", () => {
    const result = buildSynthesisObligations({ contradictionDetected: true });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("name_contradiction");
    expect(result[0].required).toBe(true);
  });

  it("returns disclose_evidence_conflict obligation when evidenceConflictDetected=true", () => {
    const result = buildSynthesisObligations({ evidenceConflictDetected: true });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("disclose_evidence_conflict");
    expect(result[0].required).toBe(true);
  });

  it("returns disclose_capability_limit obligation when capabilityLimitationRequired=true", () => {
    const result = buildSynthesisObligations({ capabilityLimitationRequired: true });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("disclose_capability_limit");
    expect(result[0].required).toBe(true);
  });

  it("returns qualify_precision obligation when precisionQualificationRequired=true", () => {
    const result = buildSynthesisObligations({ precisionQualificationRequired: true });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("qualify_precision");
    expect(result[0].required).toBe(true);
  });

  it("returns multiple obligations when multiple signals are set", () => {
    const result = buildSynthesisObligations({
      correctivePremiseRequired: true,
      contradictionDetected: true,
      evidenceConflictDetected: true,
    });
    expect(result).toHaveLength(3);
    const types = result.map((o) => o.type) as SynthesisObligationType[];
    expect(types).toContain("correct_false_premise");
    expect(types).toContain("name_contradiction");
    expect(types).toContain("disclose_evidence_conflict");
  });

  it("returns all 5 obligations when all signals are set", () => {
    const result = buildSynthesisObligations({
      correctivePremiseRequired: true,
      contradictionDetected: true,
      evidenceConflictDetected: true,
      capabilityLimitationRequired: true,
      precisionQualificationRequired: true,
    });
    expect(result).toHaveLength(5);
    for (const ob of result) {
      expect(ob.required).toBe(true);
    }
  });

  it("does not include obligations for signals set to false", () => {
    const result = buildSynthesisObligations({
      correctivePremiseRequired: false,
      contradictionDetected: true,
    });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("name_contradiction");
  });

  it("each obligation has a unique id", () => {
    const result = buildSynthesisObligations({
      correctivePremiseRequired: true,
      contradictionDetected: true,
      evidenceConflictDetected: true,
      capabilityLimitationRequired: true,
      precisionQualificationRequired: true,
    });
    const ids = new Set(result.map((o) => o.id));
    expect(ids.size).toBe(result.length);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// buildSynthesisObligationDirective
// ─────────────────────────────────────────────────────────────────────────────

describe("buildSynthesisObligationDirective", () => {
  it("returns an empty string when obligations is undefined", () => {
    expect(buildSynthesisObligationDirective(undefined)).toBe("");
  });

  it("returns an empty string when obligations is null", () => {
    expect(buildSynthesisObligationDirective(null)).toBe("");
  });

  it("returns an empty string when obligations is an empty array", () => {
    expect(buildSynthesisObligationDirective([])).toBe("");
  });

  it("returns an empty string when all obligations are not required", () => {
    const obligations: SynthesisObligation[] = [
      {
        id: "test",
        type: "correct_false_premise",
        source: "test",
        description: "test obligation",
        required: false,
      },
    ];
    expect(buildSynthesisObligationDirective(obligations)).toBe("");
  });

  it("returns a non-empty directive string when required obligations exist", () => {
    const obligations = buildSynthesisObligations({ correctivePremiseRequired: true });
    const directive = buildSynthesisObligationDirective(obligations);
    expect(directive.length).toBeGreaterThan(0);
    expect(directive).toContain("SYNTHESIS OBLIGATIONS");
  });

  it("directive includes the obligation description text", () => {
    const obligations = buildSynthesisObligations({ correctivePremiseRequired: true });
    const directive = buildSynthesisObligationDirective(obligations);
    // The directive must contain the obligation description
    expect(directive).toContain("correct_false_premise".toUpperCase());
  });

  it("directive includes ALL required obligation items when multiple exist", () => {
    const obligations = buildSynthesisObligations({
      correctivePremiseRequired: true,
      contradictionDetected: true,
      evidenceConflictDetected: true,
    });
    const directive = buildSynthesisObligationDirective(obligations);
    expect(directive).toContain("CORRECT_FALSE_PREMISE");
    expect(directive).toContain("NAME_CONTRADICTION");
    expect(directive).toContain("DISCLOSE_EVIDENCE_CONFLICT");
  });

  it("directive ends with a trailing newline so template injection is clean", () => {
    const obligations = buildSynthesisObligations({ correctivePremiseRequired: true });
    const directive = buildSynthesisObligationDirective(obligations);
    expect(directive).toMatch(/\n$/);
  });

  it("directive is numbered (1. 2. 3.) for multiple obligations", () => {
    const obligations = buildSynthesisObligations({
      correctivePremiseRequired: true,
      contradictionDetected: true,
    });
    const directive = buildSynthesisObligationDirective(obligations);
    expect(directive).toContain("1.");
    expect(directive).toContain("2.");
  });
});
