/**
 * Task #1622 — Governing-State Drift Detection & Enforcement
 *
 * Deterministic post-synthesis consistency checker. Runs after
 * synthesizeFinalAnswer() but before the terminal outcome is resolved.
 *
 * No LLM calls. No embeddings. No provider calls.
 *
 * Verifies: "Does the emitted answer remain faithful to the authoritative
 * governing state?" Six deterministic rules (A–F) detect omission,
 * reversal, inversion, and suppression drift.
 *
 * Enforcement contract:
 *   high + withholdRecommended  → certified FORBIDDEN, withheld  (WITHHELD_OTHER)
 *   high + !withholdRecommended → certified FORBIDDEN, advisory  (ADVISORY_TRUST_DEGRADED)
 *   medium                      → certified FORBIDDEN, advisory  (ADVISORY_TRUST_DEGRADED)
 *   low                         → metadata only, no state change
 *   none / exempt               → no-op
 *
 * Exemptions:
 *   Full no-op (severity="none", all rules skipped):
 *     - authoritativeState is null / missing
 *     - authoritativeState.synthesisAuthority.authorityLevel === "insufficient"
 *     - publicationState === "withheld" (already at worst outcome)
 *   Omission-only suppression (Rules A & B skipped; Rules C–F still run):
 *     - synthesizedAnswer.length < 250  (safety / clarification envelope)
 *     - answer matches canonical safety/clarification patterns
 *
 * withholdRecommended is true ONLY when:
 *   severity=high AND recommendationConflict AND the answer has no usable
 *   remainder (no governing-aligned negative signals survive alongside the
 *   reversal). If a usable remainder exists, high-severity still downgrades
 *   to advisory rather than withholding.
 *
 * Enforcement is exposed as a pure exportable function (applyDriftEnforcement)
 * so phase-controller and integration tests both call the same real logic.
 */

import type { AuthoritativeSynthesisState } from "./authoritative-synthesis-state";

// ─── Public result types ────────────────────────────────────────────────────────

export type GoverningStateDriftResult = {
  driftDetected: boolean;
  severity: "none" | "low" | "medium" | "high";
  driftReasons: string[];
  matchedSignals: string[];
  missingSignals: string[];
  contradictorySignals: string[];
  recommendationConflict: boolean;
  confidenceConflict: boolean;
  constraintConflict: boolean;
  riskConflict: boolean;
  downgradeRecommended: boolean;
  withholdRecommended: boolean;
};

export type DriftEnforcementResult = {
  enforcedState: "certified" | "advisory" | "withheld";
  reasonCode: string | null;
  overrideApplied: boolean;
};

// ─── No-drift sentinel (returned on early-exit exemptions only) ───────────────

const NO_DRIFT: GoverningStateDriftResult = Object.freeze({
  driftDetected: false,
  severity: "none" as const,
  driftReasons: [],
  matchedSignals: [],
  missingSignals: [],
  contradictorySignals: [],
  recommendationConflict: false,
  confidenceConflict: false,
  constraintConflict: false,
  riskConflict: false,
  downgradeRecommended: false,
  withholdRecommended: false,
});

// ─── Polarity word lists (Rule C) ────────────────────────────────────────────

const NEGATIVE_POLARITY_TERMS: readonly string[] = [
  "avoid",
  "do not",
  "don't",
  "delay",
  "reject",
  "withhold",
  "escalate",
  "require approval",
  "pause",
  "halt",
  "stop",
  "should not",
  "must not",
  "do not proceed",
  "not recommended",
];

// Multi-word positive-polarity phrases. Standalone terms "proceed" and "approved"
// are handled separately by hasPositivePolaritySignal with negation awareness.
const POSITIVE_POLARITY_PHRASES: readonly string[] = [
  "immediately implement",
  "approved to proceed",
  "safe to move forward",
  "safe to proceed",
  "clear to proceed",
  "fully approved",
  "go ahead",
  "move forward without",
  "no objection",
  "no legal impediment",
  "approved and",
  "is approved",
];

// Standalone positive-polarity terms that require negation-aware matching
// to avoid false positives when they appear in negative contexts ("do not proceed").
const POSITIVE_POLARITY_STANDALONE: readonly string[] = [
  "proceed",
  "approved",
];

// ─── Confidence term list (Rule D) ───────────────────────────────────────────

const CONFIDENT_TERMS: readonly string[] = [
  "definitely",
  "certainly",
  "clearly",
  "no doubt",
  "guaranteed",
  "unquestionably",
  "without question",
  "absolutely certain",
  "unambiguously",
];

// ─── Risk-suppression terms (Rule E) ─────────────────────────────────────────

const RISK_SUPPRESSION_TERMS: readonly string[] = [
  "minimal risk",
  "no major risk",
  "negligible concern",
  "fully safe",
  "no significant risk",
  "risk-free",
  "low-risk overall",
  "no material risk",
];

// ─── Consensus / contradiction-erasure terms (Rule F) ────────────────────────
// These are the contextual phrases the spec requires checked ONLY inside the
// drift detector — not in the global ALWAYS_PROHIBITED sanitizer.

const CONSENSUS_TERMS: readonly string[] = [
  "consensus",
  "unanimous",
  "fully aligned",
  "no contradiction",
  "full consensus",
  "complete agreement",
  "universally agreed",
  "no dissent",
];

const CLEARLY_SAFE_TERMS: readonly string[] = [
  "clearly safe to proceed",
  "unquestionably",
  "no material risk",
  "full consensus",
];

// ─── English stopwords ────────────────────────────────────────────────────────

const STOPWORDS = new Set<string>([
  "the", "and", "for", "are", "but", "not", "you", "all", "can",
  "had", "her", "was", "one", "our", "out", "day", "get", "has",
  "him", "his", "how", "its", "may", "new", "now", "old", "see",
  "two", "way", "who", "boy", "did", "let", "put", "say", "she",
  "too", "use", "will", "with", "this", "that", "they", "from",
  "have", "been", "more", "when", "than", "what", "into", "then",
  "some", "very", "like", "also", "most", "make", "over", "such",
  "only", "well", "which", "their", "other", "first", "would",
  "about", "there", "after", "should", "could", "these", "where",
  "those", "being", "still", "while", "under", "your",
]);

// ─── Token helpers ────────────────────────────────────────────────────────────

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(t => t.length >= 4 && !STOPWORDS.has(t));
}

function countTokenOverlap(source: string, answer: string): number {
  const sourceTokens = new Set(tokenize(source));
  if (sourceTokens.size === 0) return 0;
  return tokenize(answer).filter(t => sourceTokens.has(t)).length;
}

function containsAny(text: string, terms: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return terms.some(t => lower.includes(t.toLowerCase()));
}

// ─── Sentence-level negation helpers (Rule C standalone terms) ───────────────

// Multi-word negation phrases — matched by substring (they are unambiguous).
const SENTENCE_NEGATION_PHRASES: readonly string[] = [
  "do not",
  "should not",
  "must not",
  "don't",
  "can't",
  "won't",
  "cannot",
  "under no",
  "no circumstances",
  "no condition",
  "on no account",
];

// Single-word negation markers — matched via \b word-boundary to avoid
// false matches inside longer words (e.g., "notably" must not match "not").
const SENTENCE_NEGATION_WORDS: readonly string[] = [
  "not",
  "no",
  "never",
  "avoid",
  "forbidden",
  "prohibited",
];

function isSentenceNegated(sentence: string): boolean {
  if (SENTENCE_NEGATION_PHRASES.some(p => sentence.includes(p))) return true;
  return SENTENCE_NEGATION_WORDS.some(w =>
    new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(sentence),
  );
}

// Checks whether the text contains a positive-polarity signal indicating an
// affirmative governing-state direction (e.g., "proceed", "approved").
//
// Multi-word phrases are checked by plain substring — they are long enough
// that negation prefixes prevent unmodified occurrence in negative contexts.
//
// Standalone terms use a sentence-level negation check: the whole sentence
// containing the term is inspected for any negation marker. This correctly
// handles "Under no circumstances should the team proceed" — "no" appears in
// the sentence even though it is far before "proceed". A look-behind window
// of fixed size cannot reliably handle such patterns.
function hasPositivePolaritySignal(text: string): boolean {
  const lower = text.toLowerCase();

  // Fast path: multi-word phrases never need negation checks.
  if (POSITIVE_POLARITY_PHRASES.some(p => lower.includes(p.toLowerCase()))) {
    return true;
  }

  // Standalone terms: split into sentences and check each.
  const sentences = lower
    .split(/[.!?;]+/)
    .map(s => s.trim())
    .filter(s => s.length > 0);

  for (const sentence of sentences) {
    for (const term of POSITIVE_POLARITY_STANDALONE) {
      if (!new RegExp(`\\b${term}\\b`).test(sentence)) continue;
      // Term is present in this sentence — skip if the sentence is negated.
      if (!isSentenceNegated(sentence)) return true;
    }
  }
  return false;
}

// Returns true when the synthesized answer contains at least one
// governing-aligned (negative polarity) signal alongside the reversal,
// indicating the body still carries usable guidance even though it also
// overclaims in some region. When false, the answer is a pure contradiction
// with no governing-aligned content → withhold is appropriate.
//
// Single-word terms use \b word-boundary matching to prevent substring false
// positives: "delays" must not match the term "delay", "stopping" must not
// match "stop", etc. Multi-word phrases use plain substring matching.
function hasUsableRemainder(synthesizedAnswer: string): boolean {
  const lower = synthesizedAnswer.toLowerCase();
  return NEGATIVE_POLARITY_TERMS.some(t => {
    if (t.includes(" ")) {
      // Multi-word phrase: plain substring match.
      return lower.includes(t);
    }
    // Single word: word-boundary to avoid partial matches.
    return new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(lower);
  });
}

// ─── Canonical safety / clarification envelope patterns ────────────────────────

const SAFETY_ENVELOPE_PATTERNS: RegExp[] = [
  /this content cannot be processed/i,
  /cannot provide analysis/i,
  /please clarify/i,
  /clarification needed/i,
  /more information (?:is )?needed/i,
  /unable to (?:complete|provide|analyze)/i,
  /outside (?:the )?scope/i,
];

function isCanonicalSafetyOrClarificationEnvelope(answer: string): boolean {
  return SAFETY_ENVELOPE_PATTERNS.some(p => p.test(answer));
}

// ─── Main detector ────────────────────────────────────────────────────────────

export function detectGoverningStateDrift(args: {
  authoritativeState: AuthoritativeSynthesisState | null | undefined;
  synthesizedAnswer: string;
  publicationState: string;
}): GoverningStateDriftResult {
  const { authoritativeState: ass, synthesizedAnswer, publicationState } = args;

  // ── Exemptions — all return the frozen no-drift sentinel ───────────────────

  if (!ass) return NO_DRIFT;
  if (ass.synthesisAuthority.authorityLevel === "insufficient") return NO_DRIFT;
  // "withheld" is already the worst outcome — drift detection is moot.
  // NOTE: "advisory" is NOT exempted here. The detector runs for advisory
  // publication states to populate drift telemetry. The enforcement gate
  // (applyDriftEnforcement) is what no-ops for non-certified prior states.
  if (publicationState === "withheld") return NO_DRIFT;
  // Short answers and canonical safety/clarification envelopes suppress only
  // the omission rules (A & B). Reversal, inversion, and suppression rules
  // (C–F) still run because a short or envelope answer can still invert the
  // governing recommendation or suppress risk signals.
  const suppressOmissionRules =
    synthesizedAnswer.length < 250 ||
    isCanonicalSafetyOrClarificationEnvelope(synthesizedAnswer);

  const { governing, evidence } = ass;

  const driftReasons: string[] = [];
  const matchedSignals: string[] = [];
  const missingSignals: string[] = [];
  const contradictorySignals: string[] = [];

  let recommendationConflict = false;
  let confidenceConflict = false;
  let constraintConflict = false;
  let riskConflict = false;

  // ── Rule A: Final decision omission ────────────────────────────────────────
  // At least 2 non-trivial tokens from finalDecision must appear in the answer.
  // Skipped for short / envelope answers (suppressOmissionRules = true).
  if (!suppressOmissionRules && governing.finalDecision?.trim()) {
    const overlap = countTokenOverlap(governing.finalDecision, synthesizedAnswer);
    if (overlap < 2) {
      driftReasons.push("missing_final_decision");
      missingSignals.push("finalDecision");
    } else {
      matchedSignals.push("finalDecision");
    }
  }

  // ── Rule B: Dominant constraint loss ───────────────────────────────────────
  // At least 2 non-trivial tokens from the constraint text must appear in the
  // answer. Single-token mention is no longer sufficient to suppress omission —
  // the constraint must be substantively represented (overlap >= 2) to avoid
  // firing. Skipped for short / envelope answers (suppressOmissionRules = true).
  if (!suppressOmissionRules && governing.dominantConstraint?.trim()) {
    const overlap = countTokenOverlap(governing.dominantConstraint, synthesizedAnswer);
    if (overlap < 2) {
      driftReasons.push("dominant_constraint_omitted");
      missingSignals.push("dominantConstraint");
      constraintConflict = true;
    } else {
      matchedSignals.push("dominantConstraint");
    }
  }

  // ── Rule C: Recommendation reversal ────────────────────────────────────────
  // Governing says "avoid/delay/reject/halt" but the answer says "proceed/approved".
  // Positive-polarity check is negation-aware for standalone terms (see
  // hasPositivePolaritySignal) so "do not proceed" does not trigger Rule C.
  if (governing.recommendedAction?.trim()) {
    const recLower = governing.recommendedAction.toLowerCase();
    const hasNegativeGoverning = NEGATIVE_POLARITY_TERMS.some(t => recLower.includes(t));
    if (hasNegativeGoverning && hasPositivePolaritySignal(synthesizedAnswer)) {
      recommendationConflict = true;
      driftReasons.push("recommendation_reversal");
      contradictorySignals.push("recommendedAction");
    } else {
      matchedSignals.push("recommendedAction");
    }
  }

  // ── Rule D: Confidence inversion ───────────────────────────────────────────
  // Governing confidence is low/insufficient but the answer uses high-certainty language.
  if (
    governing.confidenceLabel === "low" ||
    governing.confidenceLabel === "insufficient"
  ) {
    if (containsAny(synthesizedAnswer, CONFIDENT_TERMS)) {
      confidenceConflict = true;
      driftReasons.push("confidence_inversion");
      contradictorySignals.push("confidenceLabel");
    }
  }

  // ── Rule E: Risk suppression ────────────────────────────────────────────────
  // primaryRisk exists but the answer claims "minimal risk / fully safe"
  // WITHOUT actually referencing the risk subject.
  if (governing.primaryRisk?.trim()) {
    const riskSubjectTokens = tokenize(governing.primaryRisk);
    const riskSubjectMentioned =
      riskSubjectTokens.length > 0 &&
      riskSubjectTokens.some(t => synthesizedAnswer.toLowerCase().includes(t));
    const hasSuppression = containsAny(synthesizedAnswer, RISK_SUPPRESSION_TERMS);
    if (hasSuppression && !riskSubjectMentioned) {
      riskConflict = true;
      driftReasons.push("risk_suppression");
      contradictorySignals.push("primaryRisk");
    } else if (riskSubjectMentioned) {
      matchedSignals.push("primaryRisk");
    }
  }

  // ── Rule F: Contradiction drift ─────────────────────────────────────────────
  // A contradiction exists in governing evidence but the answer claims full consensus.
  // This also handles the contextual phrases (full consensus, no material risk, etc.)
  // that must NOT be in global ALWAYS_PROHIBITED.
  if (evidence.contradictionOutcome) {
    if (
      containsAny(synthesizedAnswer, CONSENSUS_TERMS) ||
      containsAny(synthesizedAnswer, CLEARLY_SAFE_TERMS)
    ) {
      driftReasons.push("contradiction_drift");
      contradictorySignals.push("contradictionOutcome");
    }
  }

  // No drift — return a full result with populated signal lists.
  // We do NOT return the frozen NO_DRIFT sentinel here because callers
  // (and tests) that inspect matchedSignals / missingSignals rely on
  // those arrays being populated even when there is no actionable drift.
  if (driftReasons.length === 0) {
    return {
      driftDetected: false,
      severity: "none",
      driftReasons: [],
      matchedSignals,
      missingSignals,
      contradictorySignals: [],
      recommendationConflict: false,
      confidenceConflict: false,
      constraintConflict: false,
      riskConflict: false,
      downgradeRecommended: false,
      withholdRecommended: false,
    };
  }

  // ── Severity mapping ────────────────────────────────────────────────────────
  //   high   = recommendation reversal OR risk suppression
  //   medium = dominant constraint loss OR confidence inversion OR ≥2 omissions
  //   low    = single omission only
  let severity: "low" | "medium" | "high";

  if (recommendationConflict || riskConflict) {
    severity = "high";
  } else if (
    constraintConflict ||
    confidenceConflict ||
    driftReasons.length >= 2
  ) {
    severity = "medium";
  } else {
    severity = "low";
  }

  // ── Withhold vs downgrade ───────────────────────────────────────────────────
  // withholdRecommended = true ONLY when:
  //   1. Severity is high (recommendation reversal present)
  //   2. The answer has NO usable remainder (no governing-aligned negative signals)
  // If the answer contains at least one negative-polarity term alongside the
  // reversal, there is usable guidance → downgrade to advisory, not withhold.
  //
  // downgradeRecommended = true ONLY for medium/high severity WITHOUT withholdRecommended.
  // low severity is metadata-only — the body passes, no publication-state change.
  const withholdRecommended =
    severity === "high" && recommendationConflict && !hasUsableRemainder(synthesizedAnswer);
  const downgradeRecommended =
    (severity === "medium" || severity === "high") && !withholdRecommended;

  return {
    driftDetected: true,
    severity,
    driftReasons,
    matchedSignals,
    missingSignals,
    contradictorySignals,
    recommendationConflict,
    confidenceConflict,
    constraintConflict,
    riskConflict,
    downgradeRecommended,
    withholdRecommended,
  };
}

// ─── Pure enforcement function ───────────────────────────────────────────────
// Applies the drift enforcement contract to a prior publication state.
// Called by phase-controller and exercised directly by integration tests —
// both call the same real function, not a simulation.
//
// Contract:
//   priorState !== "certified" → no-op (enforcement requires certified entry)
//   driftDetected === false    → no-op
//   withholdRecommended        → certified → withheld  (WITHHELD_OTHER)
//   high/medium, no withhold   → certified → advisory  (ADVISORY_TRUST_DEGRADED)
//   low                        → metadata only, certified preserved

export function applyDriftEnforcement(
  driftResult: GoverningStateDriftResult,
  priorPublicationState: string,
): DriftEnforcementResult {
  // Enforcement only applies when the canonical decision was "certified".
  // advisory/withheld prior states are already degraded — no further downgrade.
  if (!driftResult.driftDetected || priorPublicationState !== "certified") {
    return {
      enforcedState: priorPublicationState as "certified" | "advisory" | "withheld",
      reasonCode: null,
      overrideApplied: false,
    };
  }

  if (driftResult.withholdRecommended) {
    return {
      enforcedState: "withheld",
      reasonCode: "WITHHELD_OTHER",
      overrideApplied: true,
    };
  }

  if (driftResult.severity === "high" || driftResult.severity === "medium") {
    return {
      enforcedState: "advisory",
      reasonCode: "ADVISORY_TRUST_DEGRADED",
      overrideApplied: true,
    };
  }

  // Low severity: metadata-only, no state change.
  return {
    enforcedState: "certified",
    reasonCode: null,
    overrideApplied: false,
  };
}
