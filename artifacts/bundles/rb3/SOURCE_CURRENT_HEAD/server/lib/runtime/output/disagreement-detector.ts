// Disagreement registry detector (task #964)
//
// Decides whether the public response should carry an "Internal Disagreement"
// block. The block is RARE by design: it surfaces only when two candidate
// conclusions remained materially in tension after validation, with neither
// path dominating the other on confidence or decisive factor.
//
// Rules (must all hold for the block to surface):
//   1. Exactly two viable candidates supplied.
//   2. Both candidates pass validation.
//   3. Their decisions are materially different (different action, not a
//      paraphrase of the same recommendation).
//   4. Both candidates clear MIN_CONFIDENCE.
//   5. The confidence gap is below DOMINANCE_THRESHOLD.
//   6. No single decisive factor already favors one path (i.e. the two
//      candidates either disagree on the decisive factor or neither names
//      one).
//   7. The resolution names a decisive factor and uses plain decision-
//      consequence language (no vague "stronger / better overall" phrasings).
//
// When a block IS emitted it is sanitized through the banned-language filter.
// If sanitization strips required content the block is suppressed entirely;
// the response itself is not partially rendered.
//
// Surfacing-rate telemetry is kept in-process so the rare-signal rule can be
// monitored — a majority-of-runs surfacing rate is a regression.

import type {
  DisagreementCandidate,
  DisagreementRecord,
  DisagreementDecisiveFactor,
} from "@shared/canonical-types";
import {
  containsBannedLanguage,
  containsNakedEstimate,
} from "./banned-language-filter";

// ── Tunables ────────────────────────────────────────────────────────────────
export const DISAGREEMENT_CONFIG = {
  /** Confidence-gap dominance threshold. Gap >= this ⇒ no disagreement. */
  DOMINANCE_THRESHOLD: 0.2,
  /** Both paths must independently clear this confidence floor. */
  MIN_CONFIDENCE: 0.4,
  /** Minimum length of the resolution string after trim. */
  MIN_RESOLUTION_CHARS: 30,
} as const;

// Phrases that betray vague resolution. Reject these — they fail the
// decision-clarity guard.
const VAGUE_RESOLUTION_PHRASES: RegExp[] = [
  /\bstronger\b/i,
  /\bmore\s+compelling\b/i,
  /\bbetter\s+overall\b/i,
  /\bjust\s+feels?\s+right\b/i,
  /\bseems?\s+like\s+the\s+right\b/i,
  /\bgut\s+says?\b/i,
  /\bon\s+balance\b(?!.*\b(risk|timing|reversibility|cost|evidence)\b)/i,
];

// Token patterns that indicate the decisive factor was actually named.
const DECISIVE_FACTOR_TOKENS: Record<DisagreementDecisiveFactor, RegExp> = {
  risk: /\b(risk|downside|exposure|blast\s*radius|harm)\b/i,
  timing: /\b(timing|window|deadline|urgency|when|sequence)\b/i,
  reversibility: /\b(reversibilit|reversible|irreversible|one[-\s]way|undo|recover)/i,
  cost: /\b(cost|expense|price|burn|cash|spend)\b/i,
  evidence: /\b(evidence|data|measurement|verified|grounding|source)\b/i,
};

export type DisagreementSuppressionReason =
  | "no_candidates"
  | "wrong_candidate_count"
  | "validation_failed"
  | "decisions_not_distinct"
  | "below_min_confidence"
  | "dominant_by_confidence"
  | "dominant_by_factor"
  | "missing_resolution"
  | "vague_resolution"
  | "unnamed_decisive_factor"
  | "sanitization_stripped_content"
  | "decision_clarity_guard";

export interface DisagreementDetectionResult {
  record: DisagreementRecord | null;
  suppressed: DisagreementSuppressionReason | null;
}

export interface DisagreementInputs {
  candidates: DisagreementCandidate[] | null | undefined;
  /** The final answer string the assembler is about to publish, if any. */
  finalAnswer?: string | null;
  /** Optional pre-built resolution string. If omitted, detector synthesizes. */
  resolution?: string | null;
  /** Optional pre-named decisive factor for the resolution. */
  decisiveFactor?: DisagreementDecisiveFactor | null;
}

// ── Telemetry counters (in-process, monotonically increasing) ───────────────
let _evaluationCount = 0;
let _surfacingCount = 0;

export function recordEvaluation(surfaced: boolean): void {
  _evaluationCount += 1;
  if (surfaced) _surfacingCount += 1;
}

export function getDisagreementSurfacingRate(): {
  evaluations: number;
  surfaced: number;
  rate: number;
} {
  return {
    evaluations: _evaluationCount,
    surfaced: _surfacingCount,
    rate: _evaluationCount === 0 ? 0 : _surfacingCount / _evaluationCount,
  };
}

export function __resetDisagreementTelemetryForTests(): void {
  _evaluationCount = 0;
  _surfacingCount = 0;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Decide whether two decisions are materially different (different action),
 * not just paraphrases of one another. Heuristic: case-folded normalized
 * forms must not be equal, and they must not share >70% token overlap.
 */
export function decisionsAreDistinct(a: string, b: string): boolean {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  if (na === nb) return false;
  const ta = new Set(na.split(" ").filter((w) => w.length > 2));
  const tb = new Set(nb.split(" ").filter((w) => w.length > 2));
  if (ta.size === 0 || tb.size === 0) return na !== nb;
  let shared = 0;
  for (const w of ta) if (tb.has(w)) shared += 1;
  const overlap = shared / Math.min(ta.size, tb.size);
  return overlap < 0.7;
}

/**
 * Run the resolution-clarity guard. Resolution must:
 *   - exist and be substantive,
 *   - NOT contain vague-decision phrasings,
 *   - explicitly reference the named decisive factor.
 */
export function validateResolutionClarity(
  resolution: string | null | undefined,
  decisiveFactor: DisagreementDecisiveFactor | null | undefined,
): { ok: true } | { ok: false; reason: "missing_resolution" | "vague_resolution" | "unnamed_decisive_factor" } {
  const text = (resolution ?? "").trim();
  if (!text || text.length < DISAGREEMENT_CONFIG.MIN_RESOLUTION_CHARS) {
    return { ok: false, reason: "missing_resolution" };
  }
  for (const rx of VAGUE_RESOLUTION_PHRASES) {
    if (rx.test(text)) return { ok: false, reason: "vague_resolution" };
  }
  if (!decisiveFactor) {
    return { ok: false, reason: "unnamed_decisive_factor" };
  }
  const factorRx = DECISIVE_FACTOR_TOKENS[decisiveFactor];
  if (!factorRx.test(text)) {
    return { ok: false, reason: "unnamed_decisive_factor" };
  }
  return { ok: true };
}

/**
 * Sanitize every string in a DisagreementRecord through the banned-language
 * filter. Returns null if any required field would have to be stripped — we
 * never partially render a disagreement block.
 */
export function sanitizeDisagreementRecord(
  record: DisagreementRecord,
): DisagreementRecord | null {
  const fields: Array<string> = [
    record.pathA.decision,
    record.pathA.reasoning,
    record.pathB.decision,
    record.pathB.reasoning,
    record.resolution,
  ];
  for (const f of fields) {
    if (containsBannedLanguage(f)) return null;
    if (containsNakedEstimate(f)) return null;
  }
  return record;
}

/**
 * Run the full detection pipeline. Returns either a sanitized
 * DisagreementRecord or a reasoned null with a suppression code.
 *
 * The decision-clarity guard against `finalAnswer` runs LAST: if attaching
 * disagreement would be inconsistent with the answer the assembler is about
 * to publish, we suppress (the response itself can downgrade separately via
 * the assembler's existing honest-failure path).
 */
export function detectMaterialDisagreement(
  input: DisagreementInputs,
): DisagreementDetectionResult {
  const result = (
    record: DisagreementRecord | null,
    suppressed: DisagreementSuppressionReason | null,
  ): DisagreementDetectionResult => {
    recordEvaluation(record !== null);
    return { record, suppressed };
  };

  const candidates = input.candidates ?? [];
  if (candidates.length === 0) return result(null, "no_candidates");
  if (candidates.length !== 2) return result(null, "wrong_candidate_count");

  const [a, b] = candidates;
  if (!a.passesValidation || !b.passesValidation) {
    return result(null, "validation_failed");
  }
  if (a.confidence < DISAGREEMENT_CONFIG.MIN_CONFIDENCE || b.confidence < DISAGREEMENT_CONFIG.MIN_CONFIDENCE) {
    return result(null, "below_min_confidence");
  }
  if (!decisionsAreDistinct(a.decision, b.decision)) {
    return result(null, "decisions_not_distinct");
  }
  if (Math.abs(a.confidence - b.confidence) >= DISAGREEMENT_CONFIG.DOMINANCE_THRESHOLD) {
    return result(null, "dominant_by_confidence");
  }
  // If only one path names a decisive factor (or both name the same one
  // decisively), the decision is collapsed by that factor — no disagreement.
  if (a.decisiveFactor && !b.decisiveFactor) return result(null, "dominant_by_factor");
  if (b.decisiveFactor && !a.decisiveFactor) return result(null, "dominant_by_factor");
  if (a.decisiveFactor && b.decisiveFactor && a.decisiveFactor === b.decisiveFactor) {
    return result(null, "dominant_by_factor");
  }

  const decisiveFactor =
    input.decisiveFactor ?? a.decisiveFactor ?? b.decisiveFactor ?? null;
  const clarity = validateResolutionClarity(input.resolution ?? null, decisiveFactor);
  if (!clarity.ok) return result(null, clarity.reason);

  const draft: DisagreementRecord = {
    pathA: { decision: a.decision.trim(), reasoning: a.reasoning.trim() },
    pathB: { decision: b.decision.trim(), reasoning: b.reasoning.trim() },
    resolution: (input.resolution ?? "").trim(),
    decisiveFactor: decisiveFactor as DisagreementDecisiveFactor,
  };

  const sanitized = sanitizeDisagreementRecord(draft);
  if (!sanitized) return result(null, "sanitization_stripped_content");

  // Decision-clarity guard: if a final answer is being published, it must
  // align with one of the two path decisions. Otherwise the disagreement
  // block would be misleading next to the answer.
  if (input.finalAnswer && input.finalAnswer.trim().length > 0) {
    const ans = input.finalAnswer.toLowerCase();
    const matchesA = decisionsOverlap(ans, sanitized.pathA.decision.toLowerCase());
    const matchesB = decisionsOverlap(ans, sanitized.pathB.decision.toLowerCase());
    if (!matchesA && !matchesB) {
      return result(null, "decision_clarity_guard");
    }
  }

  return result(sanitized, null);
}

const DECISION_STOP_WORDS = new Set([
  "from", "into", "with", "this", "that", "them", "they", "your", "their",
  "have", "will", "shall", "would", "should", "could", "about", "over",
  "under", "while", "when", "then", "than", "what", "which", "where",
  "been", "being", "does", "doing", "make", "made", "take", "took",
  "give", "gave", "next", "after", "before", "again", "still", "also",
  "very", "just", "much", "more", "less", "same", "other", "some",
]);

function decisionsOverlap(a: string, b: string): boolean {
  // Loose overlap: at least 2 distinct *content* words from b appear in a
  // as whole words. Stop-words are excluded so generic verbs like "from"
  // don't create false matches.
  const aTokens = new Set(
    a.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean),
  );
  const tokens = b
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !DECISION_STOP_WORDS.has(w));
  if (tokens.length === 0) return true;
  let hits = 0;
  for (const t of new Set(tokens)) {
    if (aTokens.has(t)) hits += 1;
    if (hits >= 2) return true;
  }
  return false;
}
