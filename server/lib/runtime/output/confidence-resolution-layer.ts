// ═══════════════════════════════════════════════════════════════════════════
// CONFIDENCE-ALIGNED RESOLUTION LAYER — Task #1253
//
// Post-finalization, non-authoritative formatter. Produces a
// `resolvedPublicAnswer` derived from the canonical answer the
// protocol already blessed, never altering routing, synthesis,
// validation, publication eligibility, truth-integrity, finalization,
// source precedence, or audit.
//
// Hard structural rules:
//   • Pure function. No I/O. No reads of any module that could
//     surface `standardOutput`.
//   • `standardOutput` is intentionally NOT a member of the input
//     surface — F-002 (baseline authority lock) is reinforced by
//     omission, and a runtime check below asserts that no value in
//     the input matches a `__BASELINE__` tracer.
//   • Every public-facing string output goes through claim-safety:
//     reject and fall back to canonical when the resolved candidate
//     introduces new entities / claims / dates / numbers / factual
//     assertions / stronger certainty than the certificate supports.
//
// Wire-in site: AFTER `final-answer-resolver` / terminal-outcome
// resolution, BEFORE public-response assembly. Never inside the
// synthesizer, validators, truth-integrity gate, finalization gate,
// or phase routing.
// ═══════════════════════════════════════════════════════════════════════════

import { createHash } from "node:crypto";
import {
  RESOLVED_PUBLIC_ANSWER_SOURCE,
  type ConfidenceResolutionResult,
  type ResolutionMode,
} from "@shared/confidence-resolution";
import type { CertificateRequiredFieldKey } from "@shared/publication-contract";

// ─── Input surface (intentionally narrow — `standardOutput` excluded) ────

export type ConfidenceTier = "none" | "low" | "medium" | "high";

export interface ConfidenceResolutionInput {
  /** The canonical, protocol-blessed final answer body. Read-only. */
  canonicalFinalAnswer: string | null;
  /** Canonical publication state from the V2 terminal outcome. */
  publicationState: "certified" | "advisory" | "withheld" | "failed" | string | null;
  publicationReasonCode?: string | null;
  /** Provenance label of the canonical body (synth / advisory_recovery
   *  / verified_phase_output / …). Distinct from
   *  `resolvedPublicAnswerSource`. */
  finalPublicAnswerSource?: string | null;
  /** Numeric confidence (0..1) when known. */
  confidenceScore?: number | null;
  /** Locked confidence tier from the truth-integrity gate. */
  confidenceTier?: ConfidenceTier | null;
  /** Validator verdict from the resolver. Only "CERTIFIED" / "ADVISORY"
   *  may be templated; everything else falls through to the canonical
   *  body unchanged. */
  validationResult?: "CERTIFIED" | "ADVISORY" | "WITHHELD" | "FAILED" | string | null;
  /** True when the cross-phase referee or any contradiction guard
   *  blocked certification. Forces resolution=none. */
  contradictionBlocked?: boolean;
  /** True when the cross-phase referee returned blocking rules. */
  refereeBlocking?: boolean;
  /** Certificate fields (decision, primary_risk, why, reversal_condition,
   *  next_action, confidence). The formatter pulls scaffolding text
   *  from these — never invents new content. */
  certificateFields?:
    | Partial<Record<CertificateRequiredFieldKey, unknown>>
    | null;
  /** Synthesizer raw output. CONTEXT ONLY — never published. */
  synthesizedOutput?: string | null;
  /** Protocol writer output. CONTEXT ONLY — never published. */
  protocolOutput?: string | null;
  /** Optional public-safety validator. The caller injects the same
   *  banned-language / naked-estimate / corruption-repair pipeline the
   *  assembler uses for `answer`. The formatter runs the candidate
   *  body through this gate AFTER claim-safety; any rejection forces
   *  pass-through to the canonical body. The formatter itself does not
   *  import filter code — keeping the dependency injected preserves
   *  purity for unit tests. */
  publicSafetyValidator?: (candidate: string) => {
    ok: boolean;
    reason?: string;
    sanitized?: string;
  };
}

// ─── Public API ──────────────────────────────────────────────────────────

export function applyConfidenceAlignedResolution(
  input: ConfidenceResolutionInput,
): ConfidenceResolutionResult {
  // F-002 reinforcement: structural assertion that no caller passed a
  // baseline tracer through any context-only slot. The formatter never
  // accepts `standardOutput` as a named field, but if a hostile caller
  // smuggled the tracer through `synthesizedOutput`/`protocolOutput`,
  // we hard-fail rather than silently process it.
  assertBaselineNotPresent(input);

  const canonical = (input.canonicalFinalAnswer ?? "").toString();
  const canonicalForHash = canonical.normalize("NFC").trim();
  const canonicalFinalAnswerHash = sha256Hex(canonicalForHash);

  // Withheld / failed / unknown publication states ─ never apply.
  const pub = input.publicationState ?? "";
  if (pub !== "certified" && pub !== "advisory") {
    return passthrough(canonical, canonicalFinalAnswerHash, [
      `publication_state_${pub || "unknown"}`,
    ]);
  }

  // Empty canonical body ─ nothing to format.
  if (canonicalForHash.length === 0) {
    return passthrough(canonical, canonicalFinalAnswerHash, ["canonical_empty"]);
  }

  // Contradiction / referee block ─ never apply (master spec hard rule).
  if (input.contradictionBlocked === true || input.refereeBlocking === true) {
    return passthrough(canonical, canonicalFinalAnswerHash, [
      "contradiction_blocked",
    ]);
  }

  // Validator verdict mismatch (e.g. WITHHELD/FAILED reaching a
  // certified/advisory column) ─ fall through.
  const vr = input.validationResult ?? "";
  if (vr && vr !== "CERTIFIED" && vr !== "ADVISORY") {
    return passthrough(canonical, canonicalFinalAnswerHash, [
      `validation_result_${vr.toLowerCase()}`,
    ]);
  }

  // Build the templated candidate body.
  const mode: ResolutionMode =
    pub === "certified"
      ? "certified_final_answer"
      : "advisory_best_supported_answer";

  const reasons: string[] = [];
  if (pub === "certified") reasons.push("certified_publication_state");
  if (pub === "advisory") reasons.push("advisory_publication_state");
  if (input.confidenceTier) reasons.push(`confidence_tier_${input.confidenceTier}`);
  if (typeof input.confidenceScore === "number") {
    reasons.push(`confidence_score_${input.confidenceScore.toFixed(2)}`);
  }

  const candidate =
    mode === "certified_final_answer"
      ? buildCertifiedTemplate(canonical, input.certificateFields ?? null)
      : buildAdvisoryTemplate(canonical, input.certificateFields ?? null);

  // Claim-safety guard.
  const guard = runClaimSafetyGuard({
    canonical: canonicalForHash,
    candidate,
    certificateFields: input.certificateFields ?? null,
    confidenceTier: input.confidenceTier ?? null,
  });
  if (!guard.ok) {
    return {
      resolvedPublicAnswer: canonical,
      resolvedPublicAnswerSource: RESOLVED_PUBLIC_ANSWER_SOURCE,
      resolutionApplied: false,
      resolutionMode: "none",
      resolutionReasons: [...reasons, "claim_safety_rejected"],
      canonicalFinalAnswerHash,
      resolutionRejectedReason: guard.reason,
    };
  }

  // Public-safety validator (banned language / naked estimates /
  // corruption repair). The same pipeline the assembler runs on
  // `answer` MUST run on the resolved body before it ships, otherwise
  // the layer can re-introduce banned/internal language pulled from
  // certificate fields. Caller-injected to keep this module pure.
  let safeBody = candidate;
  if (input.publicSafetyValidator) {
    const v = input.publicSafetyValidator(candidate);
    if (!v.ok) {
      return {
        resolvedPublicAnswer: canonical,
        resolvedPublicAnswerSource: RESOLVED_PUBLIC_ANSWER_SOURCE,
        resolutionApplied: false,
        resolutionMode: "none",
        resolutionReasons: [...reasons, "public_safety_rejected"],
        canonicalFinalAnswerHash,
        resolutionRejectedReason: v.reason ?? "public_safety_filter",
      };
    }
    if (typeof v.sanitized === "string" && v.sanitized.length > 0) {
      safeBody = v.sanitized;
    }
  }

  return {
    resolvedPublicAnswer: safeBody,
    resolvedPublicAnswerSource: RESOLVED_PUBLIC_ANSWER_SOURCE,
    resolutionApplied: true,
    resolutionMode: mode,
    resolutionReasons: reasons,
    canonicalFinalAnswerHash,
  };
}

// ─── Templates ───────────────────────────────────────────────────────────

function strField(
  fields: Partial<Record<CertificateRequiredFieldKey, unknown>> | null,
  key: CertificateRequiredFieldKey,
): string | null {
  if (!fields) return null;
  const v = fields[key];
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 ? t : null;
}

function buildCertifiedTemplate(
  canonical: string,
  fields: Partial<Record<CertificateRequiredFieldKey, unknown>> | null,
): string {
  const why = strField(fields, "why");
  const reversal = strField(fields, "reversal_condition");
  const nextAction = strField(fields, "next_action");

  // Task #2157 (P3 / BUG-12) — "## Final answer" leaked the internal frame label
  // into certified public output. Certified and advisory outputs must use the same
  // public-facing header: "## Best supported answer".
  const lines: string[] = ["## Best supported answer", "", canonical.trim(), ""];
  if (why) {
    lines.push("### Supported by", why, "");
  }
  if (reversal) {
    lines.push("### Remaining limit", reversal, "");
  }
  if (nextAction) {
    lines.push("### Practical implication", nextAction, "");
  }
  return lines.join("\n").trim();
}

function buildAdvisoryTemplate(
  canonical: string,
  fields: Partial<Record<CertificateRequiredFieldKey, unknown>> | null,
): string {
  const why = strField(fields, "why");
  const reversal = strField(fields, "reversal_condition");
  const nextAction = strField(fields, "next_action");

  const lines: string[] = ["## Best supported answer", "", canonical.trim(), ""];
  if (why) {
    lines.push("### Reasoning basis", why, "");
  }
  if (reversal) {
    lines.push("### What still limits this", reversal, "");
  }
  if (nextAction) {
    lines.push("### Practical next step", nextAction, "");
  }
  return lines.join("\n").trim();
}

// ─── Claim-safety guard ──────────────────────────────────────────────────

const STRONG_CERTAINTY_PATTERNS: RegExp[] = [
  /\bdefinitely\b/i,
  /\bcertainly\b/i,
  /\bunquestionably\b/i,
  /\bwithout (a )?doubt\b/i,
  /\bguaranteed\b/i,
  /\b(it )?is (always|never)\b/i,
  /\babsolutely\b/i,
  /\bproven\b/i,
];

const UNCERTAINTY_MARKERS: RegExp[] = [
  /\bmay\b/i,
  /\bmight\b/i,
  /\bcould\b/i,
  /\bpossibly\b/i,
  /\blikely\b/i,
  /\bsuggests\b/i,
  /\bappears\b/i,
  /\bseems\b/i,
];

interface ClaimSafetyInput {
  canonical: string;
  candidate: string;
  certificateFields: Partial<Record<CertificateRequiredFieldKey, unknown>> | null;
  confidenceTier: ConfidenceTier | null;
}

interface ClaimSafetyVerdict {
  ok: boolean;
  reason?: string;
}

export function runClaimSafetyGuard(input: ClaimSafetyInput): ClaimSafetyVerdict {
  const allowedCorpus = buildAllowedCorpus(input.canonical, input.certificateFields);
  const allowedLower = allowedCorpus.toLowerCase();

  // 0. Strongest invariant: every non-scaffold line in the candidate
  //    MUST appear verbatim (case-insensitive, whitespace-collapsed)
  //    inside the allowed corpus. The templates only wrap canonical /
  //    certificate-field text in markdown headers — anything else is a
  //    novel factual assertion the layer is not permitted to add.
  const novelLine = findNovelLine(input.candidate, allowedCorpus);
  if (novelLine) {
    return { ok: false, reason: `novel_content:${novelLine.slice(0, 60)}` };
  }

  // 1. New numbers/dates not in canonical+certificate corpus.
  const candidateNumbers = extractNumericTokens(input.candidate);
  const allowedNumbers = new Set(extractNumericTokens(allowedCorpus));
  for (const n of candidateNumbers) {
    if (!allowedNumbers.has(n)) {
      return { ok: false, reason: `new_number_or_date:${n}` };
    }
  }

  // 2. New capitalized entities (proper nouns) not in canonical/certificate.
  const allowedEntities = new Set(extractEntities(allowedCorpus));
  for (const ent of extractEntities(input.candidate)) {
    if (allowedEntities.has(ent)) continue;
    if (TEMPLATE_HEADER_WORDS.has(ent)) continue;
    return { ok: false, reason: `new_entity:${ent}` };
  }

  // 3. Stronger certainty than canonical (and than certificate confidence).
  const canonicalHasStrongCertainty = STRONG_CERTAINTY_PATTERNS.some(p =>
    p.test(input.canonical),
  );
  const candidateAddsStrongCertainty = STRONG_CERTAINTY_PATTERNS.some(p =>
    p.test(input.candidate) && !p.test(allowedLower),
  );
  if (candidateAddsStrongCertainty && !canonicalHasStrongCertainty) {
    return { ok: false, reason: "stronger_certainty_than_canonical" };
  }
  // If certificate confidence is low/medium, never let strong certainty
  // appear in the candidate that wasn't already in the canonical body.
  const certConfidenceLow =
    input.confidenceTier === "low" || input.confidenceTier === "none";
  if (
    certConfidenceLow &&
    STRONG_CERTAINTY_PATTERNS.some(p => p.test(input.candidate)) &&
    !canonicalHasStrongCertainty
  ) {
    return { ok: false, reason: "stronger_certainty_than_certificate" };
  }

  // 4. Uncertainty boundaries in canonical must be preserved verbatim.
  for (const pat of UNCERTAINTY_MARKERS) {
    const inCanonical = pat.test(input.canonical);
    const inCandidate = pat.test(input.candidate);
    if (inCanonical && !inCandidate) {
      return { ok: false, reason: `uncertainty_marker_dropped:${pat.source}` };
    }
  }

  return { ok: true };
}

const TEMPLATE_HEADER_WORDS = new Set([
  "Final",
  "Answer",
  "Best",
  "Supported",
  "Reasoning",
  "Basis",
  "Practical",
  "Implication",
  "Remaining",
  "Limit",
  "What",
  "Still",
  "Limits",
  "Next",
  "Step",
  "Where",
  "This",
]);

function buildAllowedCorpus(
  canonical: string,
  fields: Partial<Record<CertificateRequiredFieldKey, unknown>> | null,
): string {
  const parts: string[] = [canonical];
  if (fields) {
    for (const v of Object.values(fields)) {
      if (typeof v === "string") parts.push(v);
    }
  }
  return parts.join("\n");
}

const NUMERIC_TOKEN_RE = /\b\d{1,4}(?:[./-]\d{1,4})*(?:%|st|nd|rd|th)?\b/g;
function extractNumericTokens(s: string): string[] {
  const out: string[] = [];
  const m = s.match(NUMERIC_TOKEN_RE);
  if (m) {
    for (const tok of m) out.push(tok.toLowerCase());
  }
  return out;
}

/** Strip a candidate of markdown scaffolding (## / ### headers) and
 *  blank lines, return the surviving content lines. Anything that
 *  remains is a content claim the layer is responsible for.  */
function contentLinesOf(s: string): string[] {
  const out: string[] = [];
  for (const raw of s.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^#{1,6}\s+\S/.test(line)) continue;
    out.push(line);
  }
  return out;
}

function normalizeForOverlap(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Given a candidate body, return the first non-scaffold content line
 *  that does NOT appear (after whitespace-collapse + case-fold) inside
 *  the allowed corpus. Returns null when every content line is anchored
 *  to canonical / certificate text. */
function findNovelLine(candidate: string, allowedCorpus: string): string | null {
  const corpusNorm = normalizeForOverlap(allowedCorpus);
  for (const line of contentLinesOf(candidate)) {
    const lineNorm = normalizeForOverlap(line);
    if (lineNorm.length === 0) continue;
    if (!corpusNorm.includes(lineNorm)) return line;
  }
  return null;
}

const ENTITY_RE = /\b[A-Z][a-zA-Z]{2,}(?:\s+[A-Z][a-zA-Z]+){0,3}\b/g;
function extractEntities(s: string): string[] {
  const out: string[] = [];
  const m = s.match(ENTITY_RE);
  if (m) {
    for (const tok of m) {
      // Skip sentence-initial single capitalized words by checking
      // whether the same token appears lower-cased elsewhere — too
      // expensive for the volume we handle, so we keep the strict
      // form. The TEMPLATE_HEADER_WORDS set filters template scaffolding.
      out.push(tok);
    }
  }
  return out;
}

// ─── Helpers ─────────────────────────────────────────────────────────────

function passthrough(
  canonical: string,
  hash: string,
  reasons: string[],
): ConfidenceResolutionResult {
  return {
    resolvedPublicAnswer: canonical,
    resolvedPublicAnswerSource: RESOLVED_PUBLIC_ANSWER_SOURCE,
    resolutionApplied: false,
    resolutionMode: "none",
    resolutionReasons: reasons,
    canonicalFinalAnswerHash: hash,
  };
}

function sha256Hex(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

const BASELINE_TRACER = "__BASELINE__";

function assertBaselineNotPresent(input: ConfidenceResolutionInput): void {
  // Defensive — the input shape has no `standardOutput` field by design.
  // If a caller smuggled the tracer through any string slot, fail loud.
  const slots: Array<string | null | undefined> = [
    input.canonicalFinalAnswer,
    input.synthesizedOutput,
    input.protocolOutput,
    input.publicationState as string | null | undefined,
    input.publicationReasonCode,
    input.finalPublicAnswerSource,
  ];
  for (const v of slots) {
    if (typeof v === "string" && v.includes(BASELINE_TRACER)) {
      throw new Error(
        "[confidence-resolution-layer] baseline tracer detected on input — F-002 violation",
      );
    }
  }
  // The formatter's input type does not declare `standardOutput`. Any
  // attempt to read it from a Record-shaped caller is therefore a
  // structural error caught by tsc, not by this runtime check.
  const rec = input as unknown as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(rec, "standardOutput")) {
    throw new Error(
      "[confidence-resolution-layer] standardOutput is forbidden on the input surface — F-002 violation",
    );
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// ONE RESOLVED CONFIDENCE NUMBER — Task #2228 (WS3)
//
// Reconciles the several confidence/uncertainty values that circulate in the
// runtime (the displayed confidence, the per-axis uncertainty map, the
// knowledge composite, decision-state stability) into ONE resolved value plus
// a tier, and exposes it for downstream consumers (the certification-gate /
// label task and the receipt).
//
// This module only PRODUCES and EXPOSES the value. Wiring it into the
// certification gate / label decision and into client display is explicitly out
// of scope here (owned by downstream tasks).
//
// Governing rules:
//   • Pure and deterministic. No I/O, no LLM, no Date.now, no randomness.
//   • Fail toward caution. The resolved score is the CAUTIOUS MINIMUM of the
//     available measured scores, then capped DOWN — never up — by the weakest
//     per-axis uncertainty tier. A single low-confidence axis pins the whole
//     result to that band.
//   • No measured-looking number without a real measurement. When NO measured
//     score is present the result is `none`/0 with `cautionApplied=true`, not a
//     fabricated midpoint. A bare tier/label can only LOWER a measured score
//     (it acts as a ceiling), never substitute for one.
//   • Reused phases are discounted (not counted as fresh corroboration). The
//     caller may pass a reuse ratio; the resolved score is discounted
//     proportionally. The reuse signal is optional and stays inert until the
//     (unowned) phase-controller wiring populates it.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Normalized floor (0..1) below which a confidence signal is treated as
 * insufficient. Anchored to the none→low tier boundary (a score of 25 on the
 * 0..100 scale). Single source of truth shared with the psychology-hypothesis
 * injection gate so "insufficient confidence" means the same thing everywhere.
 */
export const INSUFFICIENT_CONFIDENCE_FLOOR_FRACTION = 0.25;

/**
 * Tier band lower bounds on the 0..100 scale. A resolved score at or above a
 * bound earns that tier. The none→low boundary matches
 * `INSUFFICIENT_CONFIDENCE_FLOOR_FRACTION` (0.25 × 100 = 25).
 */
export const CONFIDENCE_TIER_BANDS = {
  high: 75,
  medium: 50,
  low: 25,
} as const;

/**
 * Upward ceiling (0..100) each tier imposes when used as a cap. The weakest
 * per-axis tier (or a bare display tier) pins this ceiling: a `low` axis cannot
 * exceed the top of the low band, etc. `high` imposes no ceiling.
 */
const CONFIDENCE_TIER_CEILING: Record<ConfidenceTier, number> = {
  high: 100,
  medium: CONFIDENCE_TIER_BANDS.high - 1, // 74
  low: CONFIDENCE_TIER_BANDS.medium - 1, // 49
  none: CONFIDENCE_TIER_BANDS.low - 1, // 24
};

const CONFIDENCE_TIER_ORDINAL: Record<ConfidenceTier, number> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
};

/**
 * Weight applied to the reused-phase fraction when discounting. A session whose
 * phases were entirely reused loses this fraction of its resolved score. Reused
 * work is real but is not fresh corroboration, so it is discounted, not
 * discarded.
 */
const REUSE_DISCOUNT_WEIGHT = 0.5;

export interface ResolvedConfidenceInput {
  /** Confidence number currently shown / stored on the decision state, 0..100. */
  displayConfidenceScore?: number | null;
  /**
   * Optional display tier when only a coarse label is known (no numeric
   * measure). Treated as a CEILING, never as a measured score, so a bare label
   * cannot manufacture a measured-looking number.
   */
  displayConfidenceTier?: ConfidenceTier | null;
  /** Overall certainty from the uncertainty map, 0..100. */
  overallCertaintyScore?: number | null;
  /** Knowledge composite confidence, 0..100. */
  knowledgeCompositeScore?: number | null;
  /**
   * Per-axis confidence levels from the uncertainty map. The weakest axis caps
   * the resolved score.
   */
  perAxisConfidenceLevels?: ConfidenceTier[] | null;
  /**
   * Reused-phase accounting (Step 3). When provided with a positive total, the
   * reused fraction discounts the resolved score so reused work is not counted
   * as fresh. Optional and inert until the caller populates it.
   */
  reuse?: { reusedPhaseCount: number; totalPhaseCount: number } | null;
}

export interface ResolvedConfidence {
  /** The single reconciled confidence value, 0..100, rounded. */
  score: number;
  /** Tier derived from `score` using CONFIDENCE_TIER_BANDS. */
  tier: ConfidenceTier;
  /**
   * True when any cautious step lowered the score below the plain minimum of the
   * measured inputs (per-axis / display-tier cap, reuse discount, or a missing
   * measurement).
   */
  cautionApplied: boolean;
  /**
   * True when at least one real measured score contributed. False means the
   * result defaulted to the cautious floor rather than a fabricated number.
   */
  measurementPresent: boolean;
  /** Weakest per-axis tier seen, when axes were supplied. */
  weakestAxisTier: ConfidenceTier | null;
  /** True when the reuse discount lowered the score. */
  reuseDiscountApplied: boolean;
  /** Names of the inputs that actually contributed. */
  inputsUsed: string[];
  /** Machine-readable reason codes explaining how the value was resolved. */
  reasons: string[];
}

function clampScore(n: number): number {
  if (!Number.isFinite(n)) return 0;
  if (n < 0) return 0;
  if (n > 100) return 100;
  return n;
}

function clampFraction(n: number): number {
  if (!Number.isFinite(n)) return 0;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

/** Map a resolved 0..100 score to its tier using CONFIDENCE_TIER_BANDS. */
export function confidenceTierForScore(score: number): ConfidenceTier {
  if (score >= CONFIDENCE_TIER_BANDS.high) return "high";
  if (score >= CONFIDENCE_TIER_BANDS.medium) return "medium";
  if (score >= CONFIDENCE_TIER_BANDS.low) return "low";
  return "none";
}

function isMeasuredScore(n: number | null | undefined): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

/**
 * Reconcile the family of confidence/uncertainty signals into ONE resolved
 * value. Pure and deterministic. See the header block for the governing rules.
 */
export function resolveConfidence(
  input: ResolvedConfidenceInput,
): ResolvedConfidence {
  const reasons: string[] = [];
  const inputsUsed: string[] = [];
  const measured: number[] = [];

  if (isMeasuredScore(input.displayConfidenceScore)) {
    measured.push(clampScore(input.displayConfidenceScore));
    inputsUsed.push("display_confidence_score");
  }
  if (isMeasuredScore(input.overallCertaintyScore)) {
    measured.push(clampScore(input.overallCertaintyScore));
    inputsUsed.push("overall_certainty_score");
  }
  if (isMeasuredScore(input.knowledgeCompositeScore)) {
    measured.push(clampScore(input.knowledgeCompositeScore));
    inputsUsed.push("knowledge_composite_score");
  }

  let cautionApplied = false;
  const measurementPresent = measured.length > 0;

  // Base: cautious minimum of the measured scores. No measured score → cautious
  // floor (0), never a fabricated midpoint.
  let score: number;
  if (measurementPresent) {
    score = Math.min(...measured);
    reasons.push("cautious_minimum_of_measured");
  } else {
    score = 0;
    cautionApplied = true;
    reasons.push("no_measured_confidence_input");
  }

  // A bare display tier is a ceiling, never a measured value.
  if (input.displayConfidenceTier) {
    inputsUsed.push(`display_confidence_tier_${input.displayConfidenceTier}`);
    const ceiling = CONFIDENCE_TIER_CEILING[input.displayConfidenceTier];
    if (score > ceiling) {
      score = ceiling;
      cautionApplied = true;
      reasons.push(`display_tier_ceiling_${input.displayConfidenceTier}`);
    }
  }

  // Per-axis uncertainty cap: the weakest axis pins the ceiling.
  let weakestAxisTier: ConfidenceTier | null = null;
  const axes = input.perAxisConfidenceLevels ?? [];
  if (axes.length > 0) {
    let weakest: ConfidenceTier = "high";
    for (const a of axes) {
      if (CONFIDENCE_TIER_ORDINAL[a] < CONFIDENCE_TIER_ORDINAL[weakest]) {
        weakest = a;
      }
    }
    weakestAxisTier = weakest;
    inputsUsed.push(`per_axis_weakest_${weakest}`);
    const ceiling = CONFIDENCE_TIER_CEILING[weakest];
    if (score > ceiling) {
      score = ceiling;
      cautionApplied = true;
      reasons.push(`per_axis_uncertainty_cap_${weakest}`);
    }
  }

  // Reuse discount (Step 3): reused phases are not fresh corroboration.
  let reuseDiscountApplied = false;
  if (
    input.reuse &&
    Number.isFinite(input.reuse.totalPhaseCount) &&
    input.reuse.totalPhaseCount > 0 &&
    Number.isFinite(input.reuse.reusedPhaseCount) &&
    input.reuse.reusedPhaseCount > 0
  ) {
    const reusedFraction = clampFraction(
      input.reuse.reusedPhaseCount / input.reuse.totalPhaseCount,
    );
    if (reusedFraction > 0) {
      const before = score;
      score = score * (1 - REUSE_DISCOUNT_WEIGHT * reusedFraction);
      if (score < before) {
        reuseDiscountApplied = true;
        cautionApplied = true;
        inputsUsed.push("reuse_ratio");
        reasons.push(
          `reused_phase_discount_${Math.round(reusedFraction * 100)}pct`,
        );
      }
    }
  }

  score = Math.round(clampScore(score));
  const tier = confidenceTierForScore(score);

  return {
    score,
    tier,
    cautionApplied,
    measurementPresent,
    weakestAxisTier,
    reuseDiscountApplied,
    inputsUsed,
    reasons,
  };
}
