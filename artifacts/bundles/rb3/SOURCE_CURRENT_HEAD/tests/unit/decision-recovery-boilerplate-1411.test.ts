// ═══════════════════════════════════════════════════════════════════════════
// Task #1411 — Regression: eliminate generic boilerplate in decision-recovery
//
// Tests that the fallback pickers no longer emit hardcoded placeholder phrases
// ("Reversibility of the choice", "Time sensitivity and cost of waiting",
// "Proceed conditionally, anchored on the dominant constraint", etc.) and that
// the boilerplate detector in synthesis-quality-utils flags known bad output.
//
// All tests are deterministic — no DB, no LLM, no I/O.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import { buildAdvisoryRecoveryArtifact } from "../../server/lib/runtime/decision-recovery";
import {
  detectBoilerplate,
  BOILERPLATE_CODES,
  TEMPLATE_RESIDUE_PHRASES,
  FRAMEWORK_ONLY_TERMS,
  SYNTHESIS_GROUNDING_INSTRUCTION,
} from "../../server/lib/runtime/synthesis-quality-utils";
import type { RecoveryContext } from "../../server/lib/runtime/decision-recovery";

// ─── Helpers ──────────────────────────────────────────────────────────────

function emptyCtx(overrides: Partial<RecoveryContext> = {}): RecoveryContext {
  return {
    promptText: "Should I do this?",
    decisionShape: null,
    confidenceBand: "LOW",
    missingInputs: [],
    preBakedDecisionFrame: null,
    preBakedRecommendedAction: null,
    preBakedNextAction: null,
    preBakedDecisionDrivers: null,
    supportSignals: null,
    weaknessSignals: null,
    assumptions: null,
    ...overrides,
  };
}

// ─── A. pickDecisionDrivers does not return old generic placeholders ─────────

describe("pickDecisionDrivers — no generic placeholders (Task #1411)", () => {
  it("does not return 'Reversibility of the choice' when signals are empty", () => {
    const artifact = buildAdvisoryRecoveryArtifact(emptyCtx());
    const drivers = artifact.decisionDrivers;
    expect(drivers).toHaveLength(2); // schema min-2 must still pass
    for (const d of drivers) {
      expect(d.toLowerCase()).not.toContain("reversibility of the choice");
    }
  });

  it("does not return 'Time sensitivity and cost of waiting' when signals are empty", () => {
    const artifact = buildAdvisoryRecoveryArtifact(emptyCtx());
    const drivers = artifact.decisionDrivers;
    for (const d of drivers) {
      expect(d.toLowerCase()).not.toContain("time sensitivity and cost of waiting");
    }
  });

  it("schema still passes — decisionDrivers has ≥ 2 non-empty strings", () => {
    const artifact = buildAdvisoryRecoveryArtifact(emptyCtx());
    expect(artifact.decisionDrivers.length).toBeGreaterThanOrEqual(2);
    for (const d of artifact.decisionDrivers) {
      expect(typeof d).toBe("string");
      expect(d.trim().length).toBeGreaterThan(0);
    }
  });
});

// ─── B. Fallback uses input terms when signals contain them ────────────────

describe("pickDecisionDrivers — uses grounded signals when available (Task #1411)", () => {
  it("uses real support signals over honest-insufficient-signal pads", () => {
    const artifact = buildAdvisoryRecoveryArtifact(emptyCtx({
      promptText: "I'm deciding whether to leave my job because I can't tell if this is burnout or real misalignment.",
      supportSignals: ["burnout vs misalignment", "job satisfaction"],
    }));
    const text = artifact.decisionDrivers.join(" ").toLowerCase();
    expect(text).toContain("burnout");
    // Should NOT contain old placeholders
    expect(text).not.toContain("reversibility of the choice");
    expect(text).not.toContain("time sensitivity and cost of waiting");
  });

  it("uses weakness signals over honest-insufficient-signal pads", () => {
    const artifact = buildAdvisoryRecoveryArtifact(emptyCtx({
      promptText: "I keep starting projects and abandoning them halfway through.",
      weaknessSignals: ["project abandonment pattern", "follow-through gap"],
    }));
    const text = artifact.decisionDrivers.join(" ").toLowerCase();
    expect(text).toContain("project abandonment");
  });

  it("merges pre-baked drivers + support signals", () => {
    const artifact = buildAdvisoryRecoveryArtifact(emptyCtx({
      promptText: "Should I continue a financially unstable partnership?",
      preBakedDecisionDrivers: ["financial instability", "years of work at risk"],
      supportSignals: ["emotional drain"],
    }));
    const text = artifact.decisionDrivers.join(" ").toLowerCase();
    expect(text).toContain("financial instability");
    expect(text).toContain("emotional drain");
  });
});

// ─── C. Insufficient signal does not fabricate specifics ──────────────────

describe("insufficient signal — honest output, no fabrication (Task #1411)", () => {
  it("bottomLine is non-empty even when all signals are absent", () => {
    const artifact = buildAdvisoryRecoveryArtifact(emptyCtx());
    expect(typeof artifact.bottomLine).toBe("string");
    expect(artifact.bottomLine.trim().length).toBeGreaterThan(0);
  });

  it("recommendedAction does not contain 'Proceed conditionally' with no signals", () => {
    const artifact = buildAdvisoryRecoveryArtifact(emptyCtx());
    expect(artifact.recommendedAction.toLowerCase()).not.toContain("proceed conditionally");
  });

  it("recommendedAction does not contain 'anchored on the dominant constraint'", () => {
    const artifact = buildAdvisoryRecoveryArtifact(emptyCtx());
    expect(artifact.recommendedAction.toLowerCase()).not.toContain("dominant constraint");
  });

  it("bottomLine does not contain 'otherwise hold and re-evaluate when new information surfaces'", () => {
    const artifact = buildAdvisoryRecoveryArtifact(emptyCtx());
    expect(artifact.bottomLine.toLowerCase()).not.toContain("hold and re-evaluate when new information surfaces");
  });

  it("pickLean with real driver does not use 'the dominant constraint' literal", () => {
    const artifact = buildAdvisoryRecoveryArtifact(emptyCtx({
      supportSignals: ["caregiver dependency"],
    }));
    expect(artifact.recommendedAction.toLowerCase()).not.toContain("dominant constraint");
    // Should reference the real driver
    expect(artifact.recommendedAction.toLowerCase()).toContain("caregiver dependency");
  });
});

// ─── D. Canonical synthesis prompt contains the grounding instruction ──────

describe("SYNTHESIS_GROUNDING_INSTRUCTION — canonical content (Task #1411)", () => {
  it("exported constant contains the required grounding instruction text", () => {
    expect(SYNTHESIS_GROUNDING_INSTRUCTION).toContain("insufficient");
    expect(SYNTHESIS_GROUNDING_INSTRUCTION).toContain("specific");
    expect(SYNTHESIS_GROUNDING_INSTRUCTION).toContain("inventing");
    expect(SYNTHESIS_GROUNDING_INSTRUCTION).toContain("generic filler");
  });

  it("exported constant matches the expected canonical sentence", () => {
    expect(SYNTHESIS_GROUNDING_INSTRUCTION).toBe(
      "If the available signal is insufficient to make a section specific, say so briefly instead of inventing or using generic filler.",
    );
  });
});

// ─── E. Boilerplate detector flags framework-only sections ────────────────

describe("detectBoilerplate — flags known template residue (Task #1411)", () => {
  it("flags 'Reversibility of the choice' as TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT", () => {
    const result = detectBoilerplate("Reversibility of the choice");
    expect(result.flagged).toBe(true);
    expect(result.codes).toContain("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
  });

  it("flags 'Time sensitivity and cost of waiting' as TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT", () => {
    const result = detectBoilerplate("Time sensitivity and cost of waiting");
    expect(result.flagged).toBe(true);
    expect(result.codes).toContain("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
  });

  it("flags 'Proceed conditionally, anchored on X' as TEMPLATE_RESIDUE + UNSPECIFIC_RECOMMENDED_ACTION", () => {
    const result = detectBoilerplate("Proceed conditionally, anchored on the available data.");
    expect(result.flagged).toBe(true);
    expect(result.codes).toContain("UNSPECIFIC_RECOMMENDED_ACTION");
  });

  it("flags 'Proceed conditionally' alone as UNSPECIFIC_RECOMMENDED_ACTION", () => {
    const result = detectBoilerplate("Proceed conditionally.");
    expect(result.flagged).toBe(true);
    expect(result.codes).toContain("UNSPECIFIC_RECOMMENDED_ACTION");
  });

  it("flags 'anchored on the dominant constraint' as TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT", () => {
    const result = detectBoilerplate("Proceed, anchored on the dominant constraint.");
    expect(result.flagged).toBe(true);
    expect(result.codes).toContain("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
  });

  it("flags 'decision tradeoff creates a real constraint' as TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT", () => {
    const result = detectBoilerplate("The decision tradeoff creates a real constraint here.");
    expect(result.flagged).toBe(true);
    expect(result.codes).toContain("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
  });

  it("flags 'apparently define it outcome' as TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT", () => {
    const result = detectBoilerplate("These factors apparently define it outcome for the user.");
    expect(result.flagged).toBe(true);
    expect(result.codes).toContain("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
  });

  it("flags 'constraint that must be resolved' as TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT", () => {
    const result = detectBoilerplate("There is a constraint that must be resolved before proceeding.");
    expect(result.flagged).toBe(true);
    expect(result.codes).toContain("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
  });

  it("flags a short text with ≥ 2 framework terms as UNGROUNDED_DECISION_DRIVERS", () => {
    const text = "Reversibility and time sensitivity are the key factors.";
    const result = detectBoilerplate(text);
    expect(result.flagged).toBe(true);
    expect(result.codes).toContain("UNGROUNDED_DECISION_DRIVERS");
  });

  it("returns flagged=false and empty codes for clean grounded text", () => {
    const result = detectBoilerplate(
      "The patient's survival probability depends on treatment start time and caregiver availability.",
    );
    expect(result.flagged).toBe(false);
    expect(result.codes).toHaveLength(0);
  });

  it("returns flagged=false for empty string", () => {
    const result = detectBoilerplate("");
    expect(result.flagged).toBe(false);
  });
});

// ─── F. Detector does not over-block valid abstract / ethics / art responses ─

describe("detectBoilerplate — does NOT flag valid abstract analysis (Task #1411)", () => {
  it("does not flag ethics analysis discussing reversibility in context", () => {
    const text = `
      Platforms handling graphic war imagery must weigh historical importance against
      potential harm. The reversibility of content removal decisions matters here:
      once a public archive is deleted, the historical record may be permanently affected.
      This analysis considers the time sensitivity of public discourse and documentation.
      The dominant constraint is the platform's duty of care toward vulnerable audiences,
      balanced against preserving a historical record for future scholarship.
    `.trim();
    // This is long (> 150 chars) and mentions reversibility, time sensitivity,
    // dominant constraint — but all in a grounded ethics context.
    // The framework-only heuristic should NOT fire because the text is long.
    const result = detectBoilerplate(text);
    // TEMPLATE_RESIDUE might still fire due to exact phrase matching, but
    // UNGROUNDED_DECISION_DRIVERS and GENERIC_FRAMEWORK_BOILERPLATE must NOT fire
    // for long text (the heuristic only fires on < 150 char blocks).
    expect(result.codes).not.toContain("UNGROUNDED_DECISION_DRIVERS");
    expect(result.codes).not.toContain("GENERIC_FRAMEWORK_BOILERPLATE");
  });

  it("does not flag art theory analysis with abstract vocabulary", () => {
    const text =
      "Whether portraying trauma beautifully risks minimizing it depends on the specificity of the imagery, the community context, and the artist's framing of suffering as meaningful rather than aesthetic. Catharsis theory suggests beauty can create access; trauma scholarship warns against aestheticizing violence without consent.";
    const result = detectBoilerplate(text);
    expect(result.flagged).toBe(false);
  });

  it("does not flag a philosophical answer about cognitive bias in art", () => {
    const text =
      "Interpreting ambiguous artwork engages confirmation bias, apophenia, and projection. Each viewer grounds symbols in personal emotional memory, so 'universal' symbols (mirrors, shadows) gain meaning from cultural context, not inherent structure.";
    const result = detectBoilerplate(text);
    expect(result.flagged).toBe(false);
  });
});

// ─── G. Malformed template fragments are blocked ──────────────────────────

describe("detectBoilerplate — malformed template fragments (Task #1411)", () => {
  it("flags 'decision tradeoff creates a real constraint'", () => {
    const result = detectBoilerplate("The decision tradeoff creates a real constraint.");
    expect(result.flagged).toBe(true);
    expect(result.codes).toContain("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
  });

  it("flags 'Proceed conditionally, anchored on' in any casing", () => {
    const result = detectBoilerplate("proceed conditionally, anchored on the available evidence.");
    expect(result.flagged).toBe(true);
  });

  it("flags 'apparently define it outcome'", () => {
    const result = detectBoilerplate("These factors apparently define it outcome.");
    expect(result.flagged).toBe(true);
    expect(result.codes).toContain("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
  });

  it("flags 'constraint that must be resolved'", () => {
    const result = detectBoilerplate("This is the constraint that must be resolved.");
    expect(result.flagged).toBe(true);
    expect(result.codes).toContain("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
  });
});

// ─── Export shape validation ──────────────────────────────────────────────

describe("BOILERPLATE_CODES — export contract (Task #1411)", () => {
  it("exports all four named codes", () => {
    expect(BOILERPLATE_CODES).toContain("GENERIC_FRAMEWORK_BOILERPLATE");
    expect(BOILERPLATE_CODES).toContain("UNGROUNDED_DECISION_DRIVERS");
    expect(BOILERPLATE_CODES).toContain("UNSPECIFIC_RECOMMENDED_ACTION");
    expect(BOILERPLATE_CODES).toContain("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
  });

  it("TEMPLATE_RESIDUE_PHRASES is an array of RegExp with ≥ 7 entries", () => {
    expect(Array.isArray(TEMPLATE_RESIDUE_PHRASES)).toBe(true);
    expect(TEMPLATE_RESIDUE_PHRASES.length).toBeGreaterThanOrEqual(7);
    for (const rx of TEMPLATE_RESIDUE_PHRASES) {
      expect(rx instanceof RegExp).toBe(true);
    }
  });

  it("FRAMEWORK_ONLY_TERMS is an array of RegExp with ≥ 4 entries", () => {
    expect(Array.isArray(FRAMEWORK_ONLY_TERMS)).toBe(true);
    expect(FRAMEWORK_ONLY_TERMS.length).toBeGreaterThanOrEqual(4);
  });
});
