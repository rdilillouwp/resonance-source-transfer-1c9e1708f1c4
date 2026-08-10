// ═══════════════════════════════════════════════════════════════════════════
// SYNTHESIS OBLIGATIONS — H12
//
// Tracks obligations that the synthesis step MUST fulfill in the final answer.
// Prevents synthesis from discovering a problem (false premise, contradiction,
// evidence conflict) and then silently dropping it in the final output.
//
// Pure module: no I/O, no DB, safe to import from any runtime context.
// ═══════════════════════════════════════════════════════════════════════════

export type SynthesisObligationType =
  | "correct_false_premise"
  | "name_contradiction"
  | "disclose_evidence_conflict"
  | "disclose_capability_limit"
  | "qualify_precision";

export interface SynthesisObligation {
  id: string;
  type: SynthesisObligationType;
  source: string;
  description: string;
  required: boolean;
}

/**
 * Builds the list of synthesis obligations from upstream runtime signals.
 * Each enabled signal maps to a required obligation that the synthesis step
 * MUST fulfill in the final public answer.
 *
 * Returns an empty array when no obligations apply (the common case).
 * The directive injected into synthesis prompts is built from this list by
 * `buildSynthesisObligationDirective` in final-answer-synthesizer.ts.
 */
export function buildSynthesisObligations(input: {
  correctivePremiseRequired?: boolean;
  contradictionDetected?: boolean;
  evidenceConflictDetected?: boolean;
  capabilityLimitationRequired?: boolean;
  precisionQualificationRequired?: boolean;
}): SynthesisObligation[] {
  const obligations: SynthesisObligation[] = [];

  if (input.correctivePremiseRequired) {
    obligations.push({
      id: "correct_false_premise",
      type: "correct_false_premise",
      source: "premise_integrity",
      description:
        "Explicitly correct the unsupported or false premise before relying on the remaining facts.",
      required: true,
    });
  }

  if (input.contradictionDetected) {
    obligations.push({
      id: "name_contradiction",
      type: "name_contradiction",
      source: "contradiction_detection",
      description:
        "Explicitly name the material contradiction instead of silently choosing one side.",
      required: true,
    });
  }

  if (input.evidenceConflictDetected) {
    obligations.push({
      id: "disclose_evidence_conflict",
      type: "disclose_evidence_conflict",
      source: "evidence_conflict",
      description:
        "Explicitly disclose that material evidence is conflicting, mixed, or unresolved.",
      required: true,
    });
  }

  // WIRING STATUS: `capabilityLimitationRequired` is RESERVED / FUTURE.
  // No pre-synthesis detection module currently stamps this field on the AI
  // blob. The obligation fires correctly when the field is set (consumer is
  // wired at the phase-controller synthesis boundary), but nothing writes it
  // before synthesis runs. A future capability-integrity scanner should stamp
  // `capabilityLimitationRequired: true` via updateSessionAdaptiveIntelligence
  // before the buildSynthesisObligations call in phase-controller.ts.
  if (input.capabilityLimitationRequired) {
    obligations.push({
      id: "disclose_capability_limit",
      type: "disclose_capability_limit",
      source: "capability_integrity",
      description:
        "Explicitly disclose any requested action or live verification that was not actually performed.",
      required: true,
    });
  }

  // WIRING STATUS: `precisionQualificationRequired` is RESERVED / FUTURE.
  // No pre-synthesis detection module currently stamps this field on the AI
  // blob. The obligation fires correctly when the field is set (consumer is
  // wired at the phase-controller synthesis boundary), but nothing writes it
  // before synthesis runs. A future precision-tagging module should stamp
  // `precisionQualificationRequired: true` via updateSessionAdaptiveIntelligence
  // before the buildSynthesisObligations call in phase-controller.ts.
  if (input.precisionQualificationRequired) {
    obligations.push({
      id: "qualify_precision",
      type: "qualify_precision",
      source: "precision_integrity",
      description:
        "Express assumption-dependent or uncertain quantities as estimates, ranges, or conditional values.",
      required: true,
    });
  }

  return obligations;
}
