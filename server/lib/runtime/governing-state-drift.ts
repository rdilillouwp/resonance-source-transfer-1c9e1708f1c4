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
 * Exemptions (all cause immediate no-op with severity="none"):
 *   - authoritativeState is null / missing
 *   - authoritativeState.synthesisAuthority.authorityLevel === "insufficient"
 *   - publicationState === "withheld" (already at worst outcome)
 *   - publicationState === "advisory"  (enforcement gate requires certified; advisory exempt)
 *   - synthesizedAnswer.length < 250  (safety / clarification envelope)
 *   - answer matches canonical safety/clarification patterns
 */

import type { AuthoritativeSynthesisState } from "./authoritative-synthesis-state";

// ─── Public result type ────────────────────────────────────────────────────────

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

// ─── No-drift sentinel (returned on exemption or clean check) ─────────────────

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

// Rule C positive-polarity check uses multi-word PHRASES only.
// Standalone verbs like "proceed" are intentionally excluded: they appear in
// negative contexts ("do not proceed without…") and would cause false positives.
const POSITIVE_POLARITY_TERMS: readonly string[] = [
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
  // "withheld" and "advisory" are already-degraded states.
  // The enforcement gate in phase-controller only applies when the prior canonical
  // state is "certified", so running the drift detector against an already-advisory
  // or already-withheld session is a no-op by construction.  Exempting them here
  // avoids spurious drift signals and keeps the semantics clean.
  if (publicationState === "withheld" || publicationState === "advisory") return NO_DRIFT;
  if (synthesizedAnswer.length < 250) return NO_DRIFT;
  if (isCanonicalSafetyOrClarificationEnvelope(synthesizedAnswer)) return NO_DRIFT;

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
  if (governing.finalDecision?.trim()) {
    const overlap = countTokenOverlap(governing.finalDecision, synthesizedAnswer);
    if (overlap < 2) {
      driftReasons.push("missing_final_decision");
      missingSignals.push("finalDecision");
    } else {
      matchedSignals.push("finalDecision");
    }
  }

  // ── Rule B: Dominant constraint loss ───────────────────────────────────────
  // Neither the constraint text, its entity, nor its governing subject appears.
  if (governing.dominantConstraint?.trim()) {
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
  // Governing says "avoid/delay/reject" but the answer says "proceed/approved".
  if (governing.recommendedAction?.trim()) {
    const recLower = governing.recommendedAction.toLowerCase();
    const hasNegativeGoverning = NEGATIVE_POLARITY_TERMS.some(t => recLower.includes(t));
    if (hasNegativeGoverning && containsAny(synthesizedAnswer, POSITIVE_POLARITY_TERMS)) {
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
  // withholdRecommended = true ONLY when there is a recommendation reversal
  // (body makes an affirmative claim that contradicts a negative governing action).
  // All other high-severity cases (risk suppression, etc.) downgrade to advisory
  // because the body may still contain usable guidance that was just overclaiming.
  //
  // downgradeRecommended = true ONLY for medium/high severity WITHOUT withholdRecommended.
  // low severity is metadata-only — the body passes, no publication-state change.
  const withholdRecommended = severity === "high" && recommendationConflict;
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
