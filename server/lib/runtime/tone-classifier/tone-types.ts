// ═══════════════════════════════════════════════════════════════════════════
// TONE CLASSIFIER — Types and ToneSignalProvider seam
//
// Task #836. Implements §5.11.4-bis of the patent continuation: a deterministic
// eight-bucket tone-code classifier (TC1–TC8). The ToneSignalProvider seam is
// shared with Task #835 (Cross-Phase Contradiction Referee — rule R3
// tonal_register_drift). If #835 has already declared the seam in a different
// location, this declaration must be swapped over to import from there.
// ═══════════════════════════════════════════════════════════════════════════

export type ToneCode =
  | "TC1"
  | "TC2"
  | "TC3"
  | "TC4"
  | "TC5"
  | "TC6"
  | "TC7"
  | "TC8";

export const TONE_CODES: readonly ToneCode[] = [
  "TC1",
  "TC2",
  "TC3",
  "TC4",
  "TC5",
  "TC6",
  "TC7",
  "TC8",
] as const;

export const TONE_CODE_LABELS: Record<ToneCode, string> = {
  TC1: "declarative_neutral",
  TC2: "directive_imperative",
  TC3: "exploratory_reflective",
  TC4: "emotional_expressive",
  TC5: "adversarial_challenging",
  TC6: "creative_generative",
  TC7: "analytic_decisional",
  TC8: "meta_systemic",
};

/**
 * Terminal precedence order for tone-code evaluation.
 *
 * Precedence is **terminal, not weighted**: the first bucket in this list
 * whose detector signals meet threshold wins; lower-priority candidates are
 * recorded only in `suppressedCompetingSignals` for audit. There is no
 * scoring blend.
 */
export const TONE_PRECEDENCE_ORDER: readonly ToneCode[] = [
  "TC5",
  "TC8",
  "TC2",
  "TC6",
  "TC4",
  "TC3",
  "TC7",
  "TC1",
] as const;

export interface ToneClassificationResult {
  toneCode: ToneCode;
  matchedSignals: {
    lexicalHits: Record<string, string[]>;
    structuralMarkers: string[];
    densityMetrics: Record<string, number>;
    booleanFlags: Record<string, boolean>;
  };
  dominantSignals: string[];
  suppressedCompetingSignals: string[];
  decisionPath: string[];
  thresholdSnapshot: {
    affectiveMarkerDensityPerWords: number;
    affectiveDensityThreshold: number;
  };
  fallbackUsed: boolean;
}

/**
 * ToneSignalProvider — seam shared with Task #835 (referee rule R3).
 *
 * The Cross-Phase Contradiction Referee's R3 rule (tonal_register_drift)
 * compares the input's classified tone against the proposed packaging output's
 * re-classified tone. Both classifications go through this seam so the referee
 * is decoupled from the classifier implementation.
 */
export interface ToneSignalProvider {
  /**
   * Classify the given text deterministically. Same input MUST produce the
   * same `toneCode` and same `decisionPath` across repeated runs.
   */
  classify(text: string): ToneClassificationResult;
  /**
   * Identifier for the underlying classifier implementation, used in audit logs.
   */
  readonly providerId: string;
}

export interface ToneClassifierOptions {
  /**
   * TC4 affective-marker density threshold. Default per spec: 1 marker per 25 words
   * (i.e. 1/25 = 0.04). Configurable for tests and tuning.
   */
  affectiveDensityThreshold?: number;
}

export const DEFAULT_AFFECTIVE_DENSITY_THRESHOLD = 1 / 25;
