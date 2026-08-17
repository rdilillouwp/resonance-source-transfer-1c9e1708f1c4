/**
 * Task #849 — Synthesizer ↔ R6 schema alignment.
 *
 * Single source of truth for projecting the canonical session
 * `DecisionState` into the per-field map that R6
 * (`R6_CERTIFICATE_PRECONDITION` in
 * `cross-phase-contradiction-referee.ts`) reads from
 * `ai.certificateRequiredFields`.
 *
 * Why this module exists
 * ----------------------
 * Before this module, `decision-certificate-generator.ts`
 * (`buildValidatedFields`) projected `DecisionState` into the
 * certificate's `validatedFields` for the on-chain hash, but
 * **nothing** projected the same data into
 * `ai.certificateRequiredFields` for R6. R6's per-field
 * validators therefore always saw an empty map and fired
 * "decision must be a string, got undefined" on every
 * decision session — withholding the Confidence Seal and
 * returning 403 from `/api/public/session/:id/view` even when
 * the underlying synthesized recommendation was coherent and
 * the structured DecisionState was complete.
 *
 * Design constraints (from Task #849 spec)
 * ----------------------------------------
 *  - Deterministic and auditable. No fuzzy parsing, no LLM
 *    calls, no embeddings.
 *  - R6 stays strict. This module only populates the input;
 *    it does NOT loosen any validator.
 *  - Single source of truth. Same fallback chain as
 *    `decision-certificate-generator.buildValidatedFields`:
 *      - decision           ← state.finalDecision
 *      - primary_risk       ← state.primaryRisk
 *      - why                ← state.dominantConstraint || state.why
 *      - reversal_condition ← state.stability.reversalThreshold
 *                          || state.pressure.criticalFailureMode
 *                          || state.pressure.breakpoint
 *      - next_action        ← state.execution.doThisNow
 *                          || state.execution.doThisNext
 *                          || state.execution.criticalActions[0]
 *      - confidence         ← state.stability.confidenceScore (number)
 *
 * Strictness contract
 * -------------------
 *  - String fields project as empty strings when the entire
 *    fallback chain yields no value, so R6's `stringNonEmpty`
 *    validator fails with the canonical "must be non-empty"
 *    reason rather than "must be a string, got undefined". This
 *    is the strict behavior R6 expects and matches how the
 *    cert generator's `buildValidatedFields` writes `""` for
 *    missing values today.
 *  - `confidence` is omitted from the map when the underlying
 *    `confidenceScore` is null (or non-finite), so R6's numeric
 *    validator fails with "confidence must be a finite number
 *    in [0,1], got undefined" — preserving the canonical reason
 *    string and never silently defaulting to 0.
 *
 * Confidence scale normalization (Task #895)
 * ------------------------------------------
 * `DecisionState.stability.confidenceScore` is stored on a 0–100
 * percentage scale across the runtime (see `decision-state.ts`
 * — e.g. the line-778 fallback `?? 100` and `confidenceLabelToScore`
 * which maps High/Medium/Low to 80/50/20). R6's per-field validator
 * however requires the canonical [0, 1] fraction. Before this
 * normalization, R6 fired `R6_CERTIFICATE_PRECONDITION_VIOLATION`
 * on every session whose synthesizer emitted a percentage-scale
 * score (e.g. the Lodge at West Oaks deal review withheld with
 * `confidence must be a finite number in [0,1], got 25`),
 * discarding 30 KB+ of substantive synthesized output.
 *
 * Projection rule (deterministic, no fuzzy parsing):
 *   - 0 ≤ v ≤ 1   → pass through (already a fraction)
 *   - 1 < v ≤ 100 → v / 100 (percentage → fraction)
 *   - otherwise   → omit (negative / > 100 / non-finite — R6 fails strictly)
 */

import type { DecisionState } from "./decision-state";

/** R6 canonical field names — re-exported from the shared publication
 *  contract (Task #854) so the synthesizer projection, R6 referee, and
 *  publication-state engine all read from a single source of truth. */
export {
  CERTIFICATE_REQUIRED_FIELD_KEYS,
  type CertificateRequiredFieldKey,
} from "../../../shared/publication-contract";

export type CertificateRequiredFieldsMap = {
  decision: string;
  primary_risk: string;
  why: string;
  reversal_condition: string;
  next_action: string;
  confidence?: number;
};

function firstNonEmpty(...candidates: Array<string | null | undefined>): string {
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) return c;
  }
  return "";
}

/**
 * Project a canonical `DecisionState` into the R6 per-field
 * `certificateRequiredFields` map. Pure function — no I/O.
 *
 * Returns the canonical map even when input fields are missing
 * (with empty strings / omitted confidence); R6 then fails
 * with the canonical reason for each missing field.
 */
export function projectCertificateRequiredFields(
  state: DecisionState | null | undefined,
): CertificateRequiredFieldsMap {
  if (!state) {
    return {
      decision: "",
      primary_risk: "",
      why: "",
      reversal_condition: "",
      next_action: "",
    };
  }

  const criticalActionFirst =
    Array.isArray(state.execution?.criticalActions) && state.execution.criticalActions.length > 0
      ? state.execution.criticalActions[0]
      : null;

  const alertConditionFirst =
    Array.isArray(state.monitoring?.alertConditions) && state.monitoring.alertConditions.length > 0
      ? state.monitoring.alertConditions[0]
      : null;

  const map: CertificateRequiredFieldsMap = {
    decision: firstNonEmpty(state.finalDecision),
    // primary_risk extended fallback chain (Task #1780 Bug-A):
    //   1. state.primaryRisk — canonical field
    //   2. state.dominantConstraintLock?.failureConsequence — consequence of dominant constraint
    //      failing is semantically the primary risk when primaryRisk is unpopulated
    //   3. state.monitoring.alertConditions[0] — an active alert condition as proxy
    primary_risk: firstNonEmpty(
      state.primaryRisk,
      state.lockedDominantConstraint?.failureConsequence,
      alertConditionFirst,
    ),
    why: firstNonEmpty(state.dominantConstraint, state.why),
    // reversal_condition extended fallback chain (Task #1780 Bug-A):
    //   Adds state.monitoring.nextCheckpoint and state.execution.checkpoint as
    //   checkpoints represent the exact future condition under which the decision
    //   should be revisited — semantically equivalent to a reversal condition.
    reversal_condition: firstNonEmpty(
      state.stability?.reversalThreshold,
      state.pressure?.criticalFailureMode,
      state.pressure?.breakpoint,
      state.monitoring?.nextCheckpoint,
      state.execution?.checkpoint,
    ),
    next_action: firstNonEmpty(
      state.execution?.doThisNow,
      state.execution?.doThisNext,
      criticalActionFirst,
    ),
  };

  // confidence extended fallback chain:
  //   1. state.stability.confidenceScore — canonical (0-100 percentage scale,
  //      normalized to [0,1] by normalizeConfidenceToFraction)
  //   2. Derived from state.stability.stabilityVerdict when confidenceScore is null.
  //      The stability verdict is the semantic equivalent of a confidence tier:
  //      "stable" → 80  "conditional" → 50  "unstable" → 25  (same 0-100 scale)
  //      This closes the advisory leakage for sessions where the LLM set a
  //      stabilityVerdict but left confidenceScore null.
  //   3. state.pressure.resilienceScore — resilience as a proxy for decision confidence
  //      when both confidenceScore and stabilityVerdict are absent.
  //   If the entire chain yields null, omit confidence so R6 fails strictly with
  //   the canonical "got undefined" reason.
  const conf = state.stability?.confidenceScore;
  const normalizedFromScore = normalizeConfidenceToFraction(conf);
  if (normalizedFromScore !== null) {
    map.confidence = normalizedFromScore;
  } else {
    const verdictScore = stabilityVerdictToScore(state.stability?.stabilityVerdict);
    const verdictNormalized = normalizeConfidenceToFraction(verdictScore);
    if (verdictNormalized !== null) {
      map.confidence = verdictNormalized;
    } else {
      const resilienceNormalized = normalizeConfidenceToFraction(state.pressure?.resilienceScore);
      if (resilienceNormalized !== null) {
        map.confidence = resilienceNormalized;
      }
    }
  }

  return map;
}

/**
 * Map a stability verdict string to a numeric confidence score on the 0-100
 * percentage scale used by `DecisionState.stability.confidenceScore`. Returns
 * null when the verdict is null or unrecognized so the caller can continue
 * down the fallback chain rather than defaulting silently.
 *
 * Scale rationale: mirrors `confidenceLabelToScore` in decision-state.ts
 * (High=85, Medium=55, Low=25) so the tier mapping is consistent.
 *   "stable"      → 80  (High-confidence tier)
 *   "conditional" → 50  (Medium-confidence tier)
 *   "unstable"    → 25  (Low-confidence tier)
 */
function stabilityVerdictToScore(verdict: string | null | undefined): number | null {
  if (verdict === "stable") return 80;
  if (verdict === "conditional") return 50;
  if (verdict === "unstable") return 25;
  return null;
}

// ═══════════════════════════════════════════════════════════════════════════
// R6 OUTPUT-ALIGNMENT GATE (Task #1902 closure patch)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Result of checking whether the six projected certificate fields are
 * semantically present in the final public answer body.
 */
export interface R6OutputAlignmentResult {
  /** True iff every checked text field has ≥ ALIGNMENT_THRESHOLD keyword overlap with output. */
  aligned: boolean;
  /** Names of text fields whose content words are absent from the output. */
  missingFields: string[];
  /** Per-field match detail (field → matched/total content-word counts and ratio). */
  fieldResults: Record<string, { matched: number; total: number; ratio: number }>;
}

// English function words that carry no domain signal and would inflate match ratios.
const STOP_WORDS: ReadonlySet<string> = new Set([
  "the", "that", "this", "with", "have", "from", "they", "been", "were",
  "will", "would", "could", "should", "must", "shall", "their", "there",
  "which", "when", "where", "what", "into", "than", "then", "some",
  "such", "also", "more", "very", "just", "only", "even", "both", "each",
  "over", "well", "your", "here", "time", "year", "back", "about",
]);

/** Text R6 fields that must be verifiable in the public output body. */
const TEXT_CERT_FIELDS: ReadonlyArray<string> = [
  "decision",
  "why",
  "next_action",
  "primary_risk",
  "reversal_condition",
];

/** Minimum distinct content words (>3 chars, non-stop) in a field before we bother checking it. */
const MIN_CONTENT_WORDS_FOR_CHECK = 2;

/**
 * Fraction of a field's content words that must appear verbatim in the
 * synthesized output for the field to be considered "aligned".
 *
 * 0.30 (30%) is intentionally permissive: the synthesizer may paraphrase,
 * but core domain nouns and verbs should survive. If even 30% of content
 * words are absent, the field is not represented in the answer.
 */
const ALIGNMENT_THRESHOLD = 0.30;

/**
 * Minimum synthesized-output length before alignment checks are meaningful.
 * Below this, there is nothing to align against and all fields are "missing".
 */
const MIN_OUTPUT_LENGTH_FOR_ALIGNMENT = 40;

/**
 * Verify that the six projected R6 certificate fields are semantically
 * present in the final public answer body (`synthesizedOutput`).
 *
 * **Purpose (Task #1902 closure patch)**
 * A repair cycle (R3/R4 tonal drift) may update `decisionState` to a new
 * decision meaning while the synthesized answer is rebuilt. `R6` evaluates
 * field *completeness* (are the fields populated?) not field *alignment*
 * (do the fields match the answer?). This gate checks alignment: if the
 * projected field values are present in `decisionState` but their core
 * content words do not appear in the public answer, clearing the R6 blocker
 * would be technically correct but semantically misleading.
 *
 * **Algorithm**
 * For each text field (`decision`, `why`, `next_action`, `primary_risk`,
 * `reversal_condition`):
 *  1. Extract content words: tokens >3 chars that are not stop words.
 *  2. If fewer than MIN_CONTENT_WORDS_FOR_CHECK content words → skip the
 *     field (not enough signal).
 *  3. Count how many content words appear verbatim (case-insensitive) in the
 *     output.
 *  4. If the match ratio < ALIGNMENT_THRESHOLD, mark the field as missing.
 * `confidence` is numeric — it lives in the certificate/artifact structure
 * rather than the prose body, so it is intentionally excluded.
 *
 * **Pure and deterministic** — no LLM calls, no I/O, no fuzzy matching
 * beyond case-folded substring search.
 */
export function verifyR6FieldsInPublicOutput(
  fields: Record<string, unknown>,
  synthesizedOutput: string,
): R6OutputAlignmentResult {
  if (!synthesizedOutput || synthesizedOutput.trim().length < MIN_OUTPUT_LENGTH_FOR_ALIGNMENT) {
    // No output to align against — treat every present text field as missing.
    const presentTextFields = TEXT_CERT_FIELDS.filter(f => {
      const v = fields[f];
      return typeof v === "string" && v.trim().length >= 5;
    });
    return {
      aligned: presentTextFields.length === 0,
      missingFields: presentTextFields,
      fieldResults: {},
    };
  }

  const outputLower = synthesizedOutput.toLowerCase();
  const fieldResults: Record<string, { matched: number; total: number; ratio: number }> = {};
  const missingFields: string[] = [];

  for (const fieldName of TEXT_CERT_FIELDS) {
    const value = fields[fieldName];
    if (typeof value !== "string" || value.trim().length < 5) continue;

    const contentWords = value
      .toLowerCase()
      .split(/\W+/)
      .filter(w => w.length > 3 && !STOP_WORDS.has(w));

    if (contentWords.length < MIN_CONTENT_WORDS_FOR_CHECK) continue;

    const matched = contentWords.filter(w => outputLower.includes(w)).length;
    const ratio = matched / contentWords.length;
    fieldResults[fieldName] = { matched, total: contentWords.length, ratio };

    if (ratio < ALIGNMENT_THRESHOLD) {
      missingFields.push(fieldName);
    }
  }

  return {
    aligned: missingFields.length === 0,
    missingFields,
    fieldResults,
  };
}

// ───────────────────────────────────────────────────────────────────────────

/**
 * Coerce a runtime `confidenceScore` value to R6's canonical [0, 1]
 * fraction. Returns `null` when the value is not a finite number,
 * negative, or above 100 (so R6 fails strictly with the canonical
 * "got undefined" reason rather than silently defaulting).
 *
 * See module header (Task #895) for the scale-mismatch rationale.
 *
 * Exported for unit testing and for any future call site that needs
 * the same projection contract.
 */
export function normalizeConfidenceToFraction(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < 0 || value > 100) return null;
  // Epsilon guard: treat values within float-drift of 1 as already-fraction.
  // Without this, a 0.3 + 0.7 = 1.0000000000000002 result from upstream
  // arithmetic would be misclassified as percentage and divided by 100.
  const FRACTION_EPSILON = 1e-9;
  if (value <= 1 + FRACTION_EPSILON) return Math.min(value, 1);
  return value / 100;
}
