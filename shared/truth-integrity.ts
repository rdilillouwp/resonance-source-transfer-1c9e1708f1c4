// Truth Integrity Arbitration Layer (Task #1149)
//
// Pure, deterministic, side-effect-free module that implements the
// Stage 5.5 (truth_integrity_gate) of the locked OUTPUT_FILTER_PIPELINE.
//
// The gate is non-bypassable. Every public response must:
//   1. Have its candidate bodies (synth, baseline, advisoryRecovery)
//      collected via stages 1-4 of OUTPUT_FILTER_PIPELINE.
//   2. Be arbitrated by deterministic claim-overlap analysis here.
//   3. Have its posture and confidence forced to track the evidence
//      that survived arbitration. Downstream code may further DOWNGRADE
//      these but never override them upward.
//
// The module is a single source of truth for the patent's
// "truth integrity arbitration layer" claims (Task #1149 cluster).
//
// PATENT ANCHOR — DO NOT REWORD WITHOUT UPDATING THE CLAIMS
// CLUSTER AND `patent/scripts/check_vocabulary.sh`:
// "The truth integrity arbitration layer is non-bypassable: posture
// and confidence are derived from the surviving claim cluster, never
// from the source ladder alone."
//
// No I/O. Safe to import from client code. All inputs are strings.

import {
  pickPublicAnswerSource,
  isSubstantiveSafeBody,
  CANNED_NO_USABLE_ANSWER_LEAD,
  type SubstantiveSafeBodyOptions,
  type SubstantiveSafeBodyResult,
} from "./source-precedence";

// ── Public types ────────────────────────────────────────────────────────────

/** The four candidate slots collected at stage 5
 *  (source_candidate_collection). `none` is reserved for the
 *  withhold path. */
export type CandidateType = "synth" | "baseline" | "recovery" | "none";

/** Confidence tier reported alongside the gate's posture. The gate
 *  emits only these four buckets; downstream may map them onto the
 *  internal numeric scale. */
export type ConfidenceTier = "high" | "medium" | "low" | "none";

/** Confidence posture mirrors `ConfidencePosture` in
 *  `shared/canonical-types.ts`. We re-declare it here so this module
 *  has zero dependency on the canonical-types graph. */
export type GatePosture =
  | "not_enough_signal"
  | "useful_but_conditional"
  | "strongly_supported";

/** Block A — agreement classes from claim-overlap arbitration. */
export type AgreementType = "strong" | "partial" | "none";

/** A single candidate body considered by the gate. */
export interface Candidate {
  type: CandidateType;
  body: string;
  /** Whether this body passed stages 1-4 of the pipeline (i.e. came
   *  back ok from {@link isSubstantiveSafeBody}). */
  passedPreFilters: boolean;
  /** Diagnostic — preserved for the [TRUTH-INTEGRITY] log line. */
  preFilterReason: string | null;
}

/** Block A result. */
export interface ArbitrationResult {
  consensusScore: number;
  agreementType: AgreementType;
  contradictionFlags: string[];
  /** The candidate that should anchor the published body when
   *  agreement is `strong` or `partial`. `null` when the gate is
   *  forced into the WITHHOLD or single-candidate path. */
  dominantCandidate: Candidate | null;
}

/** Block C result. */
export interface ClaimValidation {
  coherenceScore: number;
  unsupportedAssertions: number;
  contradictionDetected: boolean;
}

/** Locked metadata schema (Block G). Returned alongside the body so
 *  downstream telemetry, the assembler, and patent-aligned inspector
 *  views can read it without re-deriving anything. */
export interface TruthIntegrityMetadata {
  candidates_considered: CandidateType[];
  agreement_type: AgreementType;
  consensus_score: number;
  coherence_score: number;
  contradictions_detected: boolean;
  posture: GatePosture;
  confidence: ConfidenceTier;
  dominant_source: CandidateType;
  /** Set when the gate had to fall back from the dominant source
   *  per Block E (repair-drift fallback). */
  fallback_source: CandidateType | null;
  /** Always literally "truth_integrity_gate" — pinned constant for
   *  patent claim verification. Do not parameterise. */
  gate: "truth_integrity_gate";
}

/** Final gate output. */
export interface TruthIntegrityResult {
  body: string;
  posture: GatePosture;
  confidence: ConfidenceTier;
  metadata: TruthIntegrityMetadata;
}

export interface TruthIntegrityInput {
  /** Synthesizer-produced body. May be null/empty. */
  synth: string | null | undefined;
  /** Baseline (non-synth) body. May be null/empty. */
  baseline: string | null | undefined;
  /** Advisory recovery body. May be null/undefined. */
  advisoryRecovery?: string | null;
  /** Validator options forwarded to {@link isSubstantiveSafeBody}. */
  validatorOptions?: SubstantiveSafeBodyOptions;
  /** Optional pre-rendered withheld envelope (the canonical canned
   *  body the assembler would otherwise emit). When provided AND
   *  the gate routes to WITHHOLD, this body is used verbatim. */
  refusalEnvelope?: string | null;
}

// ── Block A — claim extraction + overlap ────────────────────────────────────

/** Stop-words excluded from claim-token sets. */
const CLAIM_STOP_WORDS = new Set([
  "the", "and", "but", "for", "from", "into", "with", "this", "that",
  "these", "those", "have", "has", "had", "will", "would", "could",
  "should", "shall", "may", "might", "must", "been", "being", "was",
  "were", "are", "is", "am", "of", "in", "on", "at", "by", "to", "as",
  "an", "a", "or", "if", "so", "do", "does", "did", "not", "no",
  "very", "just", "much", "more", "less", "than", "then", "there",
  "their", "they", "them", "your", "you", "we", "our", "us", "i",
  "it", "its", "his", "her", "he", "she", "what", "which", "where",
  "when", "why", "how", "who", "any", "all", "some", "each", "also",
  "still", "yet", "again", "over", "under", "about", "after", "before",
]);

/** Subject pronouns, articles, and discourse markers we strip before
 *  subj+verb extraction. Discourse markers ("however", "therefore",
 *  "moreover") would otherwise be misread as the subject. */
const SUBJECT_LEAD_FILLERS = new Set([
  "the", "a", "an", "this", "that", "these", "those", "it", "they",
  "we", "you", "i", "he", "she",
  "however", "therefore", "thus", "moreover", "additionally",
  "furthermore", "meanwhile", "nevertheless", "nonetheless", "still",
  "first", "second", "third", "finally", "instead", "indeed",
]);

/** Auxiliary modal / copular verbs. These are skipped over when
 *  scanning for the *main* verb in `extractSubjectVerb`. They are
 *  not used as the subj+verb fallback signal because nearly every
 *  English action sentence contains one — they would collapse
 *  unrelated claims together. */
const AUXILIARY_VERB_TOKENS = new Set([
  "is", "are", "was", "were", "be", "being", "been", "has", "have",
  "had", "do", "does", "did", "will", "would", "shall", "should",
  "can", "could", "may", "might", "must", "ought",
]);

function isMainVerbCandidate(tok: string): boolean {
  // Heuristic: any non-trivial content token that is not an auxiliary
  // modal and is at least four characters long. This intentionally
  // accepts both inflected forms ("ships", "shipping", "shipped")
  // and bare-stem main verbs ("ship", "freeze", "cancel"), which
  // both appear after a modal in plain English ("should ship").
  // Adverbs (-ly) are skipped so they don't shadow the action word
  // when present between an auxiliary and the main verb
  // ("should definitely ship").
  if (tok.length < 4) return false;
  if (AUXILIARY_VERB_TOKENS.has(tok)) return false;
  if (CLAIM_STOP_WORDS.has(tok)) return false;
  if (tok.endsWith("ly")) return false;
  return true;
}

/** Split a body into claim sentences. Deterministic. Trims and
 *  filters short fragments. */
export function extractClaims(body: string): string[] {
  if (!body) return [];
  // Split on sentence terminators followed by whitespace, OR newlines
  // that act as paragraph breaks. Keeps determinism (no language model).
  const raw = body
    .replace(/\r\n?/g, "\n")
    .split(/(?<=[.!?])\s+|\n{2,}/g)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const out: string[] = [];
  for (const r of raw) {
    // Drop bullet glyphs + quoting prefixes for token comparison.
    const cleaned = r.replace(/^[\-*•·>\d.)\s]+/, "").trim();
    if (cleaned.length >= 4) out.push(cleaned);
  }
  return out;
}

/** Tokenise a claim into a set of content tokens (lowercased,
 *  punctuation-stripped, stop-words removed). */
export function tokenizeClaim(claim: string): Set<string> {
  const cleaned = claim
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return new Set();
  const tokens = cleaned.split(" ").filter((t) => t.length >= 3 && !CLAIM_STOP_WORDS.has(t));
  return new Set(tokens);
}

/** Extract a {subject, verb} pair from a claim for the Block A
 *  fallback test. Subject is the first non-filler content token;
 *  verb is the first downstream token that looks like a verb. */
export function extractSubjectVerb(claim: string): { subject: string | null; verb: string | null } {
  const cleaned = claim
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return { subject: null, verb: null };
  const tokens = cleaned.split(" ").filter((t) => t.length > 0);
  let subject: string | null = null;
  let verb: string | null = null;
  let i = 0;
  while (i < tokens.length && SUBJECT_LEAD_FILLERS.has(tokens[i])) i += 1;
  if (i < tokens.length) {
    subject = tokens[i];
    i += 1;
  }
  for (; i < tokens.length; i += 1) {
    if (isMainVerbCandidate(tokens[i])) {
      verb = tokens[i];
      break;
    }
  }
  return { subject, verb };
}

/** Block A predicate. Two claims match when:
 *    - their content-token Jaccard similarity is ≥ 0.60, OR
 *    - they share BOTH subject and verb (subj+verb fallback). */
export function claimsMatch(a: string, b: string): boolean {
  const ta = tokenizeClaim(a);
  const tb = tokenizeClaim(b);
  if (ta.size > 0 && tb.size > 0) {
    let intersect = 0;
    for (const t of ta) if (tb.has(t)) intersect += 1;
    const union = ta.size + tb.size - intersect;
    if (union > 0 && intersect / union >= 0.6) return true;
  }
  const sa = extractSubjectVerb(a);
  const sb = extractSubjectVerb(b);
  if (sa.subject && sa.verb && sb.subject && sb.verb) {
    if (sa.subject === sb.subject && sa.verb === sb.verb) return true;
  }
  return false;
}

/** Minimum number of content tokens (after stop-word removal) for a
 *  claim to count as substantive enough to anchor arbitration. Short
 *  fragments would otherwise win the lead-claim selection. */
const CORE_MIN_CONTENT_TOKENS = 3;

/** Identify the core conclusion sentence of a body. Heuristic: the
 *  first claim in the body that carries at least
 *  `CORE_MIN_CONTENT_TOKENS` content tokens. Lead sentences carry
 *  the conclusion in the registers we care about (operational,
 *  advisory, factual). If no claim clears the bar, fall back to the
 *  first claim of any kind. The result anchors both contradiction
 *  detection (Block C) and cross-candidate matching (Block A). */
export function coreConclusion(body: string): string | null {
  const claims = extractClaims(body);
  if (claims.length === 0) return null;
  for (const c of claims) {
    if (tokenizeClaim(c).size >= CORE_MIN_CONTENT_TOKENS) return c;
  }
  return claims[0];
}

// ── Block A — arbitration ───────────────────────────────────────────────────

const NEGATION_TOKENS = ["not", "never", "no", "without", "cannot", "can't", "won't", "shouldn't"];

function negationFlipped(a: string, b: string): boolean {
  // Approximate contradiction: one core conclusion negates a token
  // from the other's content set. This is intentionally conservative
  // — false negatives are preferable to false positives because we
  // surface contradictions in metadata.
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  const aHasNeg = NEGATION_TOKENS.some((n) => new RegExp(`\\b${n}\\b`).test(la));
  const bHasNeg = NEGATION_TOKENS.some((n) => new RegExp(`\\b${n}\\b`).test(lb));
  if (aHasNeg === bHasNeg) return false;
  // One side negates; require the verbs to match so we don't trigger
  // on unrelated negation in a long body.
  const sa = extractSubjectVerb(a);
  const sb = extractSubjectVerb(b);
  return Boolean(sa.verb && sb.verb && sa.verb === sb.verb);
}

/** Run claim-overlap arbitration across the supplied candidates.
 *  Implements Block A end-to-end. */
export function arbitrateCandidates(candidates: Candidate[]): ArbitrationResult {
  const viable = candidates.filter((c) => c.passedPreFilters && c.body.trim().length > 0);
  if (viable.length === 0) {
    return {
      consensusScore: 0,
      agreementType: "none",
      contradictionFlags: [],
      dominantCandidate: null,
    };
  }
  if (viable.length === 1) {
    return {
      consensusScore: 0,
      agreementType: "none",
      contradictionFlags: [],
      dominantCandidate: viable[0],
    };
  }

  const cores = viable.map((c) => coreConclusion(c.body));
  const contradictionFlags: string[] = [];
  // Surface every contradiction-shaped pair into metadata so the
  // honest_failure path can name the disputants. Detection is one-way
  // by construction (negationFlipped) so we still iterate i<j.
  for (let i = 0; i < viable.length; i += 1) {
    for (let j = i + 1; j < viable.length; j += 1) {
      const ci = cores[i];
      const cj = cores[j];
      if (!ci || !cj) continue;
      if (!claimsMatch(ci, cj) && negationFlipped(ci, cj)) {
        contradictionFlags.push(`${viable[i].type}_vs_${viable[j].type}`);
      }
    }
  }

  // Consensus is cluster-based: for each candidate count how many
  // others share its core conclusion (including itself). The largest
  // cluster, divided by the total viable count, is the consensus
  // score. This matches the spec's "two of three agree → partial"
  // intuition, which a pairwise-fraction would otherwise miss
  // (2 agreeing of 3 yields only 1/3 pairs but 2/3 cluster).
  const clusterSizes: number[] = viable.map((_, i) => {
    let cluster = 1;
    for (let j = 0; j < viable.length; j += 1) {
      if (i === j) continue;
      const ci = cores[i];
      const cj = cores[j];
      if (ci && cj && claimsMatch(ci, cj)) cluster += 1;
    }
    return cluster;
  });
  const largestCluster = clusterSizes.reduce((a, b) => (b > a ? b : a), 1);
  const consensusScore = largestCluster / viable.length;
  let agreementType: AgreementType;
  if (consensusScore >= 0.75) agreementType = "strong";
  else if (consensusScore >= 0.4) agreementType = "partial";
  else agreementType = "none";

  // Block B — dominant selection priority:
  //   strong → synth > baseline > recovery
  //   partial → choose the candidate whose core conclusion appears
  //             in the most other candidates (synth wins ties)
  //   none → null (gate routes to WITHHOLD or single-candidate path)
  const priority: CandidateType[] = ["synth", "baseline", "recovery"];
  const byType = new Map<CandidateType, Candidate>();
  for (const c of viable) byType.set(c.type, c);

  let dominant: Candidate | null = null;
  if (agreementType === "strong") {
    for (const t of priority) {
      const c = byType.get(t);
      if (c) {
        dominant = c;
        break;
      }
    }
  } else if (agreementType === "partial") {
    let bestScore = -1;
    for (let i = 0; i < viable.length; i += 1) {
      let score = 0;
      const ci = cores[i];
      if (!ci) continue;
      for (let j = 0; j < viable.length; j += 1) {
        if (i === j) continue;
        const cj = cores[j];
        if (cj && claimsMatch(ci, cj)) score += 1;
      }
      // Tiebreak: prefer earlier slot in `priority`.
      const tieBoost = priority.length - priority.indexOf(viable[i].type);
      const composite = score * 10 + tieBoost;
      if (composite > bestScore) {
        bestScore = composite;
        dominant = viable[i];
      }
    }
  }

  return {
    consensusScore,
    agreementType,
    contradictionFlags,
    dominantCandidate: dominant,
  };
}

// ── Block C — coherence validation ──────────────────────────────────────────

/** Tokens that mark unsupported assertions (e.g. confident verdicts
 *  unsupported by hedges in the same body). Approximate — the goal is
 *  to flag obvious overreach, not to score linguistic quality. */
const UNSUPPORTED_MARKERS: RegExp[] = [
  /\b(definitely|certainly|guaranteed|always|never)\b/i,
  /\b(proves?|proven)\b/i,
  /\b(impossible|inevitable)\b/i,
];

/** Validate a body's internal coherence. Block C. */
export function validateClaims(body: string): ClaimValidation {
  const claims = extractClaims(body);
  if (claims.length === 0) {
    return { coherenceScore: 0, unsupportedAssertions: 0, contradictionDetected: false };
  }
  let unsupported = 0;
  for (const c of claims) {
    for (const rx of UNSUPPORTED_MARKERS) {
      if (rx.test(c)) {
        unsupported += 1;
        break;
      }
    }
  }
  let contradictions = 0;
  let coreContradiction = false;
  const core = coreConclusion(body);
  if (core) {
    for (const c of claims) {
      if (c === core) continue;
      if (negationFlipped(core, c)) {
        contradictions += 1;
        coreContradiction = true;
        break;
      }
    }
  }
  // Coherence score: 1.0 - penalties. Unsupported assertions and
  // contradictions both subtract.
  const unsupportedPenalty = Math.min(0.5, unsupported * 0.15);
  const contradictionPenalty = Math.min(0.5, contradictions * 0.5);
  const coherenceScore = Math.max(0, 1 - unsupportedPenalty - contradictionPenalty);
  return {
    coherenceScore,
    unsupportedAssertions: unsupported,
    contradictionDetected: coreContradiction,
  };
}

// ── Block D — confidence-language rewrite map ───────────────────────────────

interface RewriteRule {
  match: RegExp;
  replace: string;
}

/** Rewrite rules applied when the gate downgrades confidence below
 *  what the body's language would otherwise suggest. Each rule is a
 *  literal regex with a literal replacement. No paraphrasing. */
const REWRITE_RULES_TO_LOW: RewriteRule[] = [
  { match: /\b(?:we|you|I)\s+strongly\s+recommend\b/gi, replace: "one option to consider is" },
  { match: /\b(definitely|certainly|guaranteed)\b/gi, replace: "tentatively" },
  { match: /\b(?:proves?|proven)\b/gi, replace: "suggests" },
  { match: /\b(?:always|never)\b/gi, replace: "often" },
  { match: /\b(?:will\s+(?:succeed|work|fail))\b/gi, replace: "may $1" },
  { match: /\bbest\s+choice\b/gi, replace: "one workable option" },
];

const REWRITE_RULES_TO_MEDIUM: RewriteRule[] = [
  { match: /\b(definitely|certainly|guaranteed)\b/gi, replace: "likely" },
  { match: /\b(?:proves?|proven)\b/gi, replace: "indicates" },
  { match: /\bbest\s+choice\b/gi, replace: "a strong option" },
];

/** Apply Block D rewrites to make body language track the
 *  gate-assigned confidence tier. Returns whether any substitution
 *  occurred so the metadata can record an adjustment. */
export function enforceConfidenceAlignment(
  body: string,
  confidence: ConfidenceTier,
): { body: string; adjusted: boolean } {
  if (!body || confidence === "high") return { body, adjusted: false };
  const rules =
    confidence === "low" || confidence === "none"
      ? REWRITE_RULES_TO_LOW
      : REWRITE_RULES_TO_MEDIUM;
  let out = body;
  let adjusted = false;
  for (const rule of rules) {
    if (rule.match.test(out)) {
      out = out.replace(rule.match, rule.replace);
      adjusted = true;
    }
  }
  return { body: out, adjusted };
}

// ── Block E — repair-drift fallback ─────────────────────────────────────────

/** Token-set Jaccard between two bodies — used as the structural
 *  similarity check after a repair pass. */
export function bodyJaccard(a: string, b: string): number {
  const ta = tokenizeClaim(a);
  const tb = tokenizeClaim(b);
  if (ta.size === 0 && tb.size === 0) return 1;
  if (ta.size === 0 || tb.size === 0) return 0;
  let intersect = 0;
  for (const t of ta) if (tb.has(t)) intersect += 1;
  const union = ta.size + tb.size - intersect;
  return union === 0 ? 0 : intersect / union;
}

/** Block E predicate. A repaired body must keep ≥ 0.70 Jaccard with
 *  the original AND must not introduce a fresh contradiction. */
export function verifyRepairIntegrity(original: string, repaired: string): boolean {
  if (!original || !repaired) return false;
  if (bodyJaccard(original, repaired) < 0.7) return false;
  const co = coreConclusion(original);
  const cr = coreConclusion(repaired);
  if (co && cr && negationFlipped(co, cr)) return false;
  return true;
}

// ── Block F — WITHHOLD shape ────────────────────────────────────────────────

/** Locked WITHHOLD body. The gate emits this when no candidate can
 *  legitimately anchor a published answer. The opening sentence is
 *  preserved verbatim from {@link CANNED_NO_USABLE_ANSWER_LEAD} so
 *  the existing detector in `shared/source-precedence.ts` continues
 *  to recognise the envelope. */
export const TRUTH_INTEGRITY_WITHHOLD_BODY =
  `${CANNED_NO_USABLE_ANSWER_LEAD} ` +
  "The truth integrity arbitration layer could not assemble a coherent claim cluster from " +
  "the available candidate sources, so no posture above not_enough_signal can be supported. " +
  "What is needed: a successful re-run, or additional context that produces internally " +
  "consistent claims.";

// ── Block G — collection + gate orchestration ───────────────────────────────

/** Stage 5 — collect candidate bodies that survived stages 1-4. */
export function collectCandidateSources(
  input: TruthIntegrityInput,
): Candidate[] {
  const opts = input.validatorOptions ?? {};
  const slots: Array<{ type: CandidateType; raw: string | null | undefined }> = [
    { type: "synth", raw: input.synth },
    { type: "baseline", raw: input.baseline },
    { type: "recovery", raw: input.advisoryRecovery },
  ];
  const out: Candidate[] = [];
  for (const slot of slots) {
    if (slot.raw == null) {
      out.push({
        type: slot.type,
        body: "",
        passedPreFilters: false,
        preFilterReason: "absent",
      });
      continue;
    }
    const result: SubstantiveSafeBodyResult = isSubstantiveSafeBody(slot.raw, opts);
    out.push({
      type: slot.type,
      body: result.ok ? result.body : (typeof slot.raw === "string" ? slot.raw : ""),
      passedPreFilters: result.ok,
      preFilterReason: result.ok ? null : (result.reason ?? "rejected"),
    });
  }
  return out;
}

interface PostureDecision {
  posture: GatePosture;
  confidence: ConfidenceTier;
  /** Whether this is the WITHHOLD path. */
  withhold: boolean;
}

function pickPostureFromArbitration(
  arbitration: ArbitrationResult,
  validation: ClaimValidation,
  viableCount: number,
): PostureDecision {
  // WITHHOLD path — no viable candidate, or contradiction in core
  // conclusion, or coherence score below the floor.
  if (
    viableCount === 0 ||
    arbitration.contradictionFlags.length > 0 ||
    validation.contradictionDetected ||
    validation.coherenceScore < 0.4
  ) {
    return { posture: "not_enough_signal", confidence: "none", withhold: true };
  }
  // Single candidate — Block B forces low confidence + qualified posture.
  if (viableCount === 1) {
    return { posture: "useful_but_conditional", confidence: "low", withhold: false };
  }
  // Multiple candidates with no consensus — the gate refuses to pick.
  // This is the WITHHOLD path that the patent's "non-bypassable"
  // sentence explicitly contemplates.
  if (arbitration.agreementType === "none") {
    return { posture: "not_enough_signal", confidence: "none", withhold: true };
  }
  // Partial agreement — cap at qualified / medium, gated on Block C
  // coherence ≥ 0.50.
  if (arbitration.agreementType === "partial") {
    if (validation.coherenceScore < 0.5) {
      return { posture: "useful_but_conditional", confidence: "low", withhold: false };
    }
    return { posture: "useful_but_conditional", confidence: "medium", withhold: false };
  }
  // Strong agreement — gated on Block C coherence ≥ 0.75 for high
  // confidence, ≥ 0.50 for medium, otherwise capped at low.
  if (validation.coherenceScore >= 0.75) {
    return { posture: "strongly_supported", confidence: "high", withhold: false };
  }
  if (validation.coherenceScore >= 0.5) {
    return { posture: "useful_but_conditional", confidence: "medium", withhold: false };
  }
  return { posture: "useful_but_conditional", confidence: "low", withhold: false };
}

/** Stage 6 — the truth integrity gate itself. */
export function truthIntegrityGate(input: TruthIntegrityInput): TruthIntegrityResult {
  const candidates = collectCandidateSources(input);
  const considered: CandidateType[] = candidates.map((c) => c.type);
  const arbitration = arbitrateCandidates(candidates);
  const dominant = arbitration.dominantCandidate;
  const viable = candidates.filter((c) => c.passedPreFilters && c.body.trim().length > 0);

  // Validate the dominant body's coherence (or, when none was
  // selected, fall back to the first viable candidate so we still
  // report a coherence_score for the metadata).
  const probedBody = dominant?.body ?? viable[0]?.body ?? "";
  const validation = validateClaims(probedBody);

  const decision = pickPostureFromArbitration(arbitration, validation, viable.length);

  // WITHHOLD path: emit the locked envelope verbatim. The refusal
  // envelope passed in by the caller (when present) overrides only
  // the lead so the existing UX/canned-answer expectations remain
  // intact; the trailing arbitration sentence is appended for
  // patent + telemetry alignment.
  if (decision.withhold || dominant === null) {
    const body =
      input.refusalEnvelope && input.refusalEnvelope.trim().length > 0
        ? input.refusalEnvelope
        : TRUTH_INTEGRITY_WITHHOLD_BODY;
    return {
      body,
      posture: decision.posture,
      confidence: decision.confidence,
      metadata: {
        candidates_considered: considered,
        agreement_type: arbitration.agreementType,
        consensus_score: arbitration.consensusScore,
        coherence_score: validation.coherenceScore,
        contradictions_detected:
          arbitration.contradictionFlags.length > 0 || validation.contradictionDetected,
        posture: decision.posture,
        confidence: decision.confidence,
        dominant_source: "none",
        fallback_source: null,
        gate: "truth_integrity_gate",
      },
    };
  }

  // Block D — rewrite confidence language as needed.
  const rewritten = enforceConfidenceAlignment(dominant.body, decision.confidence);
  // Block E — repair-drift integrity guard. If the rewrite silently
  // mangled the body, fall back through the priority chain.
  let finalBody = rewritten.body;
  let dominantType: CandidateType = dominant.type;
  let fallbackSource: CandidateType | null = null;
  if (rewritten.adjusted && !verifyRepairIntegrity(dominant.body, rewritten.body)) {
    // Search the priority chain for an alternative viable candidate.
    const fallbackOrder: CandidateType[] = ["synth", "baseline", "recovery"];
    let recovered = false;
    for (const t of fallbackOrder) {
      if (t === dominant.type) continue;
      const cand = viable.find((c) => c.type === t);
      if (!cand) continue;
      const reAlign = enforceConfidenceAlignment(cand.body, decision.confidence);
      if (verifyRepairIntegrity(cand.body, reAlign.body)) {
        finalBody = reAlign.body;
        fallbackSource = cand.type;
        dominantType = cand.type;
        recovered = true;
        break;
      }
    }
    if (!recovered) {
      // No fallback survived. Force WITHHOLD per Block E.
      return {
        body: TRUTH_INTEGRITY_WITHHOLD_BODY,
        posture: "not_enough_signal",
        confidence: "none",
        metadata: {
          candidates_considered: considered,
          agreement_type: arbitration.agreementType,
          consensus_score: arbitration.consensusScore,
          coherence_score: validation.coherenceScore,
          contradictions_detected: true,
          posture: "not_enough_signal",
          confidence: "none",
          dominant_source: "none",
          fallback_source: dominant.type,
          gate: "truth_integrity_gate",
        },
      };
    }
  }

  return {
    body: finalBody,
    posture: decision.posture,
    confidence: decision.confidence,
    metadata: {
      candidates_considered: considered,
      agreement_type: arbitration.agreementType,
      consensus_score: arbitration.consensusScore,
      coherence_score: validation.coherenceScore,
      contradictions_detected:
        arbitration.contradictionFlags.length > 0 || validation.contradictionDetected,
      posture: decision.posture,
      confidence: decision.confidence,
      dominant_source: dominantType,
      fallback_source: fallbackSource,
      gate: "truth_integrity_gate",
    },
  };
}

// ── Convenience: source-precedence parity for legacy callers ────────────────
//
// Some legacy call sites still want to know "which source did we pick?".
// They can derive that from the gate metadata, but we expose a thin
// helper that runs the gate AND returns the source-precedence shape so
// the [PUBLIC-FALLBACK] log line keeps working. Pure delegation —
// pickPublicAnswerSource is the canonical ladder for that question.

export interface GateWithLegacySource extends TruthIntegrityResult {
  legacySource: ReturnType<typeof pickPublicAnswerSource>;
}

export function truthIntegrityGateWithLegacySource(
  input: TruthIntegrityInput,
): GateWithLegacySource {
  const gate = truthIntegrityGate(input);
  const legacySource = pickPublicAnswerSource({
    synth: input.synth ?? null,
    baseline: input.baseline ?? null,
    advisoryRecovery: input.advisoryRecovery ?? null,
    refusalEnvelope: input.refusalEnvelope ?? null,
    validatorOptions: input.validatorOptions,
  });
  return { ...gate, legacySource };
}
