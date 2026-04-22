// Embedded-signal derivation + quality gates (task #965)
//
// Each helper takes raw assessment data and returns a sanitized, validated
// embedded signal — or `undefined` if the candidate fails its quality gate.
// The assembler/generators call these so the public surface only carries
// signals that satisfy the artifact-intelligence contract:
//
//   - decisive factor: singular, specific, non-vague, causally framed
//   - scope boundary: required when the run depends on assumptions OR is
//     misuse-prone; suppressed otherwise
//   - evidence basis: only categories actually present; downgrades posture
//     when assumptions/inferred-only sit beside high confidence
//   - reversibility: pass-through; never defaulted
//   - falsifiability: rejected when trivial / extreme-unlikely / non-material
//   - no-forced-answer: collapses qualified/strong responses missing the
//     verdict, decisive factor, or coherent action recommendation
//
// All helpers are pure and synchronous. They never mutate inputs and never
// touch storage; the assembler is responsible for routing the result.

import type {
  PublicResponse,
  ConfidencePosture,
  EvidenceCategory,
  ReversibilityClass,
  FalsifiabilityRecord,
} from "@shared/canonical-types";

// ── Decisive factor ────────────────────────────────────────────────────────

const VAGUE_DECISIVE_PHRASES: RegExp[] = [
  /\bstronger\b/i,
  /\bbetter\s+overall\b/i,
  /\bvarious\s+factors\b/i,
  /\bseveral\s+(?:reasons|factors|drivers)\b/i,
  /\boverall\b/i,
  /\bgenerally\b/i,
  /\bmany\s+reasons\b/i,
  /\bnumerous\s+factors\b/i,
  /\bit\s+depends\b/i,
];

const MULTI_DRIVER_CONJUNCTIONS_SRC =
  "(?:,|;|\\band\\b|\\bplus\\b|\\bas well as\\b|\\balong with\\b)";

/**
 * Decisive factor must be a single sentence, specific, and not vague.
 * Returns the cleaned string or undefined when it fails the gate.
 *
 * Causality is enforced by the caller: it must answer "if this factor
 * changed, would the decision change?" The synthesizer signals causality
 * by setting `causallyLinked` to `true` (default true to preserve existing
 * generator behavior; the test suite exercises the false path explicitly).
 */
export function validateDecisiveFactor(
  candidate: string | undefined | null,
  opts: { causallyLinked?: boolean } = {},
): string | undefined {
  if (typeof candidate !== "string") return undefined;
  const trimmed = candidate.trim();
  if (trimmed.length < 8 || trimmed.length > 240) return undefined;
  if (opts.causallyLinked === false) return undefined;
  for (const rx of VAGUE_DECISIVE_PHRASES) {
    if (rx.test(trimmed)) return undefined;
  }
  // Singular: more than one independent driver chained with conjunctions
  // is rejected. We allow at most one such conjunction (e.g. an adjectival
  // "and" inside a single phrase like "supplier cost and timing risk").
  const conjunctions = trimmed.match(new RegExp(MULTI_DRIVER_CONJUNCTIONS_SRC, "gi"));
  if (conjunctions && conjunctions.length > 1) return undefined;
  return trimmed;
}

// ── Scope boundary ─────────────────────────────────────────────────────────

/**
 * Scope boundary is suppressed when not required (purely factual / low
 * variance). When required, the candidate must be a non-empty,
 * single-sentence phrasing — paragraphs are rejected as too long.
 */
export function validateScopeBoundary(
  candidate: string | undefined | null,
  opts: { boundaryRequired: boolean },
): string | undefined {
  if (!opts.boundaryRequired) return undefined;
  if (typeof candidate !== "string") return undefined;
  const trimmed = candidate.trim();
  if (trimmed.length < 12 || trimmed.length > 280) return undefined;
  return trimmed;
}

// ── Evidence basis + posture coherence ─────────────────────────────────────

const VALID_CATEGORIES: ReadonlySet<EvidenceCategory> = new Set([
  "verified_data",
  "assumptions",
  "inferred_patterns",
]);

export interface EvidenceCoherenceResult {
  evidenceBasis?: EvidenceCategory[];
  posture: ConfidencePosture;
  /** True when the original posture had to be downgraded for coherence. */
  downgraded: boolean;
}

export function applyEvidenceBasis(
  rawCategories: EvidenceCategory[] | undefined | null,
  posture: ConfidencePosture,
): EvidenceCoherenceResult {
  if (!Array.isArray(rawCategories) || rawCategories.length === 0) {
    return { posture, downgraded: false };
  }
  // Dedup + filter to known categories, preserve canonical order.
  const present = new Set<EvidenceCategory>();
  for (const c of rawCategories) {
    if (VALID_CATEGORIES.has(c)) present.add(c);
  }
  if (present.size === 0) return { posture, downgraded: false };
  const ordered: EvidenceCategory[] = [];
  for (const c of ["verified_data", "assumptions", "inferred_patterns"] as const) {
    if (present.has(c)) ordered.push(c);
  }
  // Authority constraint: assumptions/inferred-only cannot sit beside
  // strongly_supported. Downgrade to useful_but_conditional in that case.
  const hasVerified = present.has("verified_data");
  if (!hasVerified && posture === "strongly_supported") {
    return { evidenceBasis: ordered, posture: "useful_but_conditional", downgraded: true };
  }
  return { evidenceBasis: ordered, posture, downgraded: false };
}

// ── Reversibility ──────────────────────────────────────────────────────────

const VALID_REVERSIBILITY: ReadonlySet<ReversibilityClass> = new Set([
  "reversible",
  "costly_to_reverse",
  "irreversible",
]);

export function validateReversibility(
  candidate: ReversibilityClass | null | undefined,
): ReversibilityClass | undefined {
  if (!candidate) return undefined;
  return VALID_REVERSIBILITY.has(candidate) ? candidate : undefined;
}

// ── Falsifiability ─────────────────────────────────────────────────────────

const TRIVIAL_FALSIFIABILITY_PATTERNS: RegExp[] = [
  /^if\s+conditions?\s+change/i,
  /^if\s+things?\s+(?:shift|change)/i,
  /\bsomething\s+changes?\b/i,
  /\banything\s+changes?\b/i,
  /^if\s+the\s+market\s+(?:changes|shifts)\b/i,
];

const EXTREME_UNLIKELY_PATTERNS: RegExp[] = [
  /\bblack\s+swan\b/i,
  /\bonce\s+in\s+a\s+century\b/i,
  /\bextinction[-\s]level\b/i,
  /\bnuclear\s+war\b/i,
  /\bact\s+of\s+god\b/i,
];

/**
 * Falsifiability quality gate. Rejects trivial / extreme-unlikely /
 * non-material conditions. A condition is "non-material" when the
 * expectedImpact field reads as cosmetic — e.g. empty or "minor wording
 * tweak". Rejected records are suppressed (no user-visible line, no
 * structured storage).
 */
export function validateFalsifiability(
  candidate: FalsifiabilityRecord | undefined | null,
): FalsifiabilityRecord | undefined {
  if (!candidate || typeof candidate !== "object") return undefined;
  const condition = typeof candidate.condition === "string" ? candidate.condition.trim() : "";
  const timeframe = typeof candidate.timeframe === "string" ? candidate.timeframe.trim() : "";
  const expectedImpact =
    typeof candidate.expectedImpact === "string" ? candidate.expectedImpact.trim() : "";
  if (condition.length < 10 || timeframe.length < 2 || expectedImpact.length < 6) {
    return undefined;
  }
  for (const rx of TRIVIAL_FALSIFIABILITY_PATTERNS) {
    if (rx.test(condition)) return undefined;
  }
  for (const rx of EXTREME_UNLIKELY_PATTERNS) {
    if (rx.test(condition)) return undefined;
  }
  // Non-material expectedImpact heuristics.
  if (/\b(?:no\s+real\s+impact|cosmetic|wording|minor\s+tweak|negligible)\b/i.test(expectedImpact)) {
    return undefined;
  }
  return { condition, timeframe, expectedImpact };
}

/**
 * Render a falsifiability record into a single user-visible sentence.
 * Format matches the task spec exactly so the rendered surface is
 * scannable and the test suite can assert on it.
 */
export function formatFalsifiabilitySentence(record: FalsifiabilityRecord): string {
  return `This conclusion would likely be wrong if ${record.condition} occurs within ${record.timeframe}.`;
}

// ── No-forced-answer rule ──────────────────────────────────────────────────

/**
 * Returns true when the response has the three required components for
 * publication at qualified/strong: a defensible answer, a clear decisive
 * factor, and a coherent action recommendation. The action check is a
 * heuristic — we look for an imperative verb in the answer text. The
 * caller is responsible for downgrading to honest_failure when this
 * returns false.
 */
const ACTION_VERB_RX =
  /\b(?:do|don'?t|stop|start|pick|choose|avoid|build|ship|hold|wait|negotiate|stabili[sz]e|cut|prioriti[sz]e|sequence|defer|escalate|reframe|test|verify|measure|reduce|increase|continue|reject|accept|publish|withhold|delay|expedite|focus|move|act|use|adopt|rework|pause|resume|invest|sell|exit|enter|switch|migrate|deploy|release)\b/i;

export function hasCoherentAction(answer: string | undefined): boolean {
  if (!answer || typeof answer !== "string") return false;
  return ACTION_VERB_RX.test(answer);
}

export function passesNoForcedAnswer(
  response: PublicResponse,
): { ok: true } | { ok: false; reason: string } {
  if (response.confidencePosture === "not_enough_signal") return { ok: true };
  if (!response.answer || response.answer.trim().length === 0) {
    return { ok: false, reason: "No defensible answer was available, so no answer was forced." };
  }
  if (!response.decisiveFactor || response.decisiveFactor.trim().length === 0) {
    return {
      ok: false,
      reason: "No single decision driver could be identified, so no answer was forced.",
    };
  }
  if (!hasCoherentAction(response.answer)) {
    return {
      ok: false,
      reason: "The drafted answer did not contain a coherent action, so no answer was forced.",
    };
  }
  return { ok: true };
}
