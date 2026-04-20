// ═══════════════════════════════════════════════════════════════════════════
// TONE CLASSIFIER — Public surface (Task #836).
// ═══════════════════════════════════════════════════════════════════════════

export {
  TONE_CODES,
  TONE_CODE_LABELS,
  TONE_PRECEDENCE_ORDER,
  DEFAULT_AFFECTIVE_DENSITY_THRESHOLD,
} from "./tone-types";
export type {
  ToneCode,
  ToneClassificationResult,
  ToneClassifierOptions,
  ToneSignalProvider,
} from "./tone-types";
export {
  classifyTone,
  deterministicToneSignalProvider,
  TONE_CLASSIFIER_VERSION,
} from "./tone-classifier";
export type { NormalizedInput } from "./tone-detectors";

import type { ToneCode } from "./tone-types";

/**
 * Phase-weighting deltas implied by the detected tone code.
 *
 * Per spec §5.11.4-bis:
 *   TC1, TC7 → increase weight of factual-extraction phases.
 *   TC3, TC4, TC8 → increase weight of symbolic-interpretation phases.
 *   TC2, TC5, TC6 → no weight delta (handled via packaging / ADES gates).
 *
 * These are DELTA adjustments to existing weighting inputs, not replacement
 * route logic. Tone must never alter substantive analytical reasoning.
 */
export interface TonePhaseWeightDeltas {
  factualBoost: number;
  symbolicBoost: number;
  appliedFor: ToneCode;
  rationale: string;
}

const FACTUAL_BOOST = 0.15;
const SYMBOLIC_BOOST = 0.15;

export function getPhaseWeightDeltas(toneCode: ToneCode): TonePhaseWeightDeltas {
  switch (toneCode) {
    case "TC1":
    case "TC7":
      return {
        factualBoost: FACTUAL_BOOST,
        symbolicBoost: 0,
        appliedFor: toneCode,
        rationale: `${toneCode} → factual-extraction phase weighting boosted by ${FACTUAL_BOOST}`,
      };
    case "TC3":
    case "TC4":
    case "TC8":
      return {
        factualBoost: 0,
        symbolicBoost: SYMBOLIC_BOOST,
        appliedFor: toneCode,
        rationale: `${toneCode} → symbolic-interpretation phase weighting boosted by ${SYMBOLIC_BOOST}`,
      };
    case "TC2":
    case "TC5":
    case "TC6":
      return {
        factualBoost: 0,
        symbolicBoost: 0,
        appliedFor: toneCode,
        rationale: `${toneCode} → no phase-weighting delta (packaging/ADES path)`,
      };
  }
}

/**
 * Packaging-family selection hint per §5.11.4-bis. TC2/TC6 select among
 * EXISTING packaging-family variants only — no new variants are created.
 *
 * The packaging variant ids correspond to existing packaging modes already
 * supported by the packaging phases (phase_17–phase_24). Other tone codes
 * carry no packaging hint (selection follows the default protocol-driven path).
 */
export type PackagingFamilyHint =
  | "directive_action_oriented"
  | "creative_open_ended"
  | null;

export function getPackagingFamilyHint(toneCode: ToneCode): PackagingFamilyHint {
  if (toneCode === "TC2") return "directive_action_oriented";
  if (toneCode === "TC6") return "creative_open_ended";
  return null;
}

/**
 * Phase IDs that participate in packaging (phase_17–phase_24). Single source
 * of truth — both the high-level phase prompt builder and the deep-shield
 * retry path consume this set when deciding whether to inject the
 * tone-packaging hint snippet into the system prompt.
 */
export const PACKAGING_PHASE_IDS: ReadonlySet<string> = new Set<string>([
  "phase_17",
  "phase_18",
  "phase_19",
  "phase_20",
  "phase_21",
  "phase_22",
  "phase_23",
  "phase_24",
]);

/**
 * Hint snippets injected into the system prompt of packaging phases.
 * These NEVER alter substantive analysis — only delivery STYLE.
 */
export const TONE_PACKAGING_HINT_SNIPPETS: Readonly<Record<string, string>> = {
  directive_action_oriented:
    "TONE-PACKAGING HINT (TC2 directive_imperative): the user issued a clear directive. Favor crisp, action-oriented phrasing and front-load the requested action. Do not change substantive analysis or omit required sections.",
  creative_open_ended:
    "TONE-PACKAGING HINT (TC6 creative_generative): the user requested creative generation. Favor open-ended, generative phrasing within the existing packaging variant. Do not change substantive analysis or omit required sections.",
};

export function getTonePackagingHintSnippet(
  hint: PackagingFamilyHint,
): string | null {
  if (!hint) return null;
  return TONE_PACKAGING_HINT_SNIPPETS[hint] ?? null;
}

/**
 * TC5 routes to the EXISTING ADES adversarial-input handling reachable from
 * `ades-containment.ts`. This helper expresses that routing decision but does
 * not duplicate the adversarial logic itself.
 */
export function shouldInvokeAdversarialGate(toneCode: ToneCode): boolean {
  return toneCode === "TC5";
}

/**
 * Phase IDs in the FACTUAL-EXTRACTION family. TC1/TC7 (positive
 * `factualBoost`) bias delivery STYLE on these phases toward concise,
 * evidence-forward phrasing. Substantive analysis is unchanged.
 */
export const FACTUAL_EXTRACTION_PHASE_IDS: ReadonlySet<string> = new Set<string>([
  "phase_1",
  "phase_2",
  "phase_3",
]);

/**
 * Phase IDs in the SYMBOLIC-INTERPRETATION family. TC3/TC4/TC8 (positive
 * `symbolicBoost`) bias delivery STYLE on these phases toward richer,
 * interpretive phrasing. Substantive analysis is unchanged.
 */
export const SYMBOLIC_INTERPRETATION_PHASE_IDS: ReadonlySet<string> = new Set<string>([
  "phase_4",
  "phase_5",
  "phase_6",
  "phase_7",
  "phase_8",
]);

/**
 * Phase-weighting style snippets, parallel to TONE_PACKAGING_HINT_SNIPPETS.
 * Mapped by tone code rather than family, since TC1↔TC7 and TC3↔TC4↔TC8 each
 * carry slightly different rationales the audit log should reflect.
 */
export const TONE_PHASE_WEIGHT_SNIPPETS: Readonly<Record<string, string>> = {
  TC1: "TONE-WEIGHT HINT (TC1 neutral_inquiry): user posed a neutral inquiry. Slightly favor concise, evidence-forward phrasing in this factual-extraction phase. Do not omit required sections or alter analysis.",
  TC7: "TONE-WEIGHT HINT (TC7 decision_seeking): user is seeking a decision. Slightly favor concise, evidence-forward phrasing in this factual-extraction phase. Do not omit required sections or alter analysis.",
  TC3: "TONE-WEIGHT HINT (TC3 reflective_exploratory): user is in reflective/exploratory register. Slightly favor richer, interpretive phrasing in this symbolic-interpretation phase. Do not omit required sections or alter analysis.",
  TC4: "TONE-WEIGHT HINT (TC4 emotionally_loaded): user input carries affective density. Slightly favor richer, interpretive phrasing in this symbolic-interpretation phase. Do not omit required sections or alter analysis.",
  TC8: "TONE-WEIGHT HINT (TC8 systemic_meta): user references the system itself. Slightly favor richer, interpretive phrasing in this symbolic-interpretation phase. Do not omit required sections or alter analysis.",
};

/**
 * Returns the family-snippet that should be appended to the system prompt of
 * `phaseId` given the tone code, or null when no snippet applies.
 *   TC1/TC7  →  factual-extraction phase  →  TC{1,7} snippet
 *   TC3/TC4/TC8  →  symbolic-interpretation phase  →  TC{3,4,8} snippet
 *   anything else (or wrong family) → null (non-interference)
 */
export function getTonePhaseFamilySnippet(
  toneCode: ToneCode,
  phaseId: string,
): string | null {
  if ((toneCode === "TC1" || toneCode === "TC7") && FACTUAL_EXTRACTION_PHASE_IDS.has(phaseId)) {
    return TONE_PHASE_WEIGHT_SNIPPETS[toneCode] ?? null;
  }
  if (
    (toneCode === "TC3" || toneCode === "TC4" || toneCode === "TC8") &&
    SYMBOLIC_INTERPRETATION_PHASE_IDS.has(phaseId)
  ) {
    return TONE_PHASE_WEIGHT_SNIPPETS[toneCode] ?? null;
  }
  return null;
}
