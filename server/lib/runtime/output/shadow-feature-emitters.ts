// Shadow-feature public-surface emitters (task #774)
//
// The runtime already does pre-scan, constraint extraction, contradiction
// detection, evidence grounding, insufficiency detection, self-correction,
// and inevitability reasoning. Until this module landed, none of those
// findings were visible to the user. These emitters take raw internal
// payloads and produce sanitized, public-safe entries that the response
// generators can route into the appropriate `PublicResponse` blocks.
//
// Hard rules every emitter respects:
//   - No internal phase / module / layer names.
//   - No raw scores, ratios, or thresholds.
//   - No orchestration or branching language ("pipeline", "executor",
//     "fallback", "if score >= …", etc.).
//   - No proprietary engine terms.
//
// Each emitter returns prefixed user-friendly strings. The prefixes match
// the public-surface map in the behavior-contract spec.

import type { InternalAssessment } from "@shared/canonical-types";

// ── Hidden-by-design tokens ─────────────────────────────────────────────
// These patterns identify text that must never appear in any emitted
// public-surface entry. The check happens AFTER the caller's own
// formatting so we catch leaks at the last mile.
const HIDDEN_TOKEN_PATTERNS: RegExp[] = [
  /\bphase[_\s-]?\d+[a-z]?\b/i,
  /\bP\d{1,3}_[A-Z_]+\b/,
  /\bpsych_\d+\b/i,
  /\b(governor|orchestrat\w*|executor|pipeline|registry|sharpening|synthesi[sz]\w*|scaffold\w*|hardlock\w*|hardwithhold|hardwithheld)\b/i,
  /\b(constraint[- ]selection|evidence[- ]grounding|self[- ]correction|inevitability[- ]evaluator|pre[- ]scan|hypothesis[- ]generator|cognitive[- ]model[- ]builder|adversarial[- ]challenge|narration[- ]builder|delivery[- ]gate|finalization[- ]gate|knowledge[- ]gap|four[- ]layer[- ]contract)\b/i,
  /\b(coverage[_ ]ratio|grounding[_ ]coverage|strong[_ ]grounding[_ ]ratio|recoverability[_ ]score|verification[_ ]failures|critical[_ ]unverified|contradiction[_ ]severity|conclusion[_ ]stability|answerability[_ ]band|prompt[_ ]complexity)\b/i,
  /\b(if|when)\s+\w+\s*(>=|<=|>|<|==)\s*\d/,
  /\bbranch(ing)?\b|\bgate\b|\bfeature[- ]flag\b|\broute[- ]profile\b/i,
  /\b(layer|module)\s*[:#]?\s*\w+/i,
];

// Task #887: extend with canonical terminal-state leak patterns from the
// governance contract so emitter-side scrubbing can never disagree with the
// delivery-gate scanner about what counts as a structural leak.
import { INTERNAL_TERMINAL_STATE_LEAK_PATTERNS as _GC_TERMINAL_LEAK } from "@shared/governance-contract";

const INTERNAL_LEAK_PATTERNS: Array<{ re: RegExp; replacement: string }> = [
  { re: /run[_-]?id\s*[:=]\s*[\w-]+/gi, replacement: "" },
  { re: /session[_-]?id\s*[:=]\s*\d+/gi, replacement: "" },
  { re: /\b[a-f0-9]{32,}\b/gi, replacement: "" },
  { re: /(\/[\w.-]+){2,}\.[a-z]{1,4}/g, replacement: "" },
  { re: /\bat\s+\w+\s+\([^)]+:\d+:\d+\)/g, replacement: "" },
  ..._GC_TERMINAL_LEAK.map((re) => ({ re, replacement: "" })),
];

const MAX_ENTRY_CHARS = 220;

/** Strip noisy tokens, collapse whitespace, cap length. */
function cleanString(raw: string): string {
  let out = String(raw);
  for (const { re, replacement } of INTERNAL_LEAK_PATTERNS) {
    out = out.replace(re, replacement);
  }
  out = out.replace(/\s+/g, " ").trim();
  if (out.length > MAX_ENTRY_CHARS) out = out.slice(0, MAX_ENTRY_CHARS - 1) + "…";
  return out;
}

/** True when a string is safe to emit publicly. */
export function isPublicSafe(s: string): boolean {
  if (typeof s !== "string") return false;
  if (s.trim().length === 0) return false;
  return !HIDDEN_TOKEN_PATTERNS.some(re => re.test(s));
}

/** Strip, sanitize, and reject if the result is not public-safe. */
function sanitizeOrDrop(raw: string): string | null {
  const cleaned = cleanString(raw);
  if (cleaned.length === 0) return null;
  if (!isPublicSafe(cleaned)) return null;
  return cleaned;
}

function dedupeCapped(items: string[], cap: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= cap) break;
  }
  return out;
}

// ── Constraint extraction → "Key constraints shaping this answer" ──────
//
// Inputs are the user-facing constraint descriptions surfaced by the
// constraint-selection engine. We accept either string descriptions or
// structured `{ description, label }` records.

export interface RawConstraintEntry {
  description?: string | null;
  canonicalLabel?: string | null;
  category?: string | null;
}

const CONSTRAINT_PREFIX = "Key constraint shaping this answer: ";

export function emitConstraintEntries(
  raw: Array<RawConstraintEntry | string> | null | undefined,
  cap = 4,
): string[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const out: string[] = [];
  for (const item of raw) {
    const desc = typeof item === "string" ? item : (item?.description ?? item?.canonicalLabel ?? "");
    const cleaned = sanitizeOrDrop(desc);
    if (!cleaned) continue;
    out.push(`${CONSTRAINT_PREFIX}${cleaned}`);
  }
  return dedupeCapped(out, cap);
}

// ── Contradiction detection → "Internal tension I found in your framing"

export interface RawContradictionEntry {
  tension?: string | null;
  assumptionMade?: string | null;
  alternativeInterpretation?: string | null;
}

const TENSION_PREFIX = "Internal tension in your framing: ";

export function emitContradictionEntries(
  raw: RawContradictionEntry[] | null | undefined,
  cap = 3,
): string[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const out: string[] = [];
  for (const item of raw) {
    const tension = item?.tension ? cleanString(item.tension) : "";
    if (!tension) continue;
    let entry = tension;
    if (item?.assumptionMade) {
      const assumption = cleanString(item.assumptionMade);
      if (assumption) entry = `${tension} — I went with: ${assumption}`;
    }
    if (entry.length > MAX_ENTRY_CHARS) entry = entry.slice(0, MAX_ENTRY_CHARS - 1) + "…";
    if (!isPublicSafe(entry)) continue;
    out.push(`${TENSION_PREFIX}${entry}`);
  }
  return dedupeCapped(out, cap);
}

// ── Evidence grounding → "What this conclusion is actually resting on" ──
//
// We accept the most-relevant verified or user-stated claim texts. Raw
// scores stay inside the grounding module — only the source descriptions
// surface here.

const GROUNDING_PREFIX = "This conclusion is resting on: ";

export function emitGroundingEntries(
  rawSources: string[] | null | undefined,
  cap = 4,
): string[] {
  if (!Array.isArray(rawSources) || rawSources.length === 0) return [];
  const out: string[] = [];
  for (const src of rawSources) {
    const cleaned = sanitizeOrDrop(src);
    if (!cleaned) continue;
    out.push(`${GROUNDING_PREFIX}${cleaned}`);
  }
  return dedupeCapped(out, cap);
}

// ── Insufficiency detection → "Where the input wasn't enough" ──────────
//
// Distinct from "missing inputs we'd ask you for next" — this is the
// observed gap. The phrasing acknowledges what part of the input couldn't
// carry the weight it was being asked to.

const INSUFFICIENCY_PREFIX = "Where the input wasn't enough: ";

export function emitInsufficiencyEntries(
  rawGaps: string[] | null | undefined,
  cap = 4,
): string[] {
  if (!Array.isArray(rawGaps) || rawGaps.length === 0) return [];
  const out: string[] = [];
  for (const gap of rawGaps) {
    const cleaned = sanitizeOrDrop(gap);
    if (!cleaned) continue;
    out.push(`${INSUFFICIENCY_PREFIX}${cleaned}`);
  }
  return dedupeCapped(out, cap);
}

// ── Self-correction → "What I rejected before settling here" ───────────
//
// Only emitted when the correction actually changed the outcome. The raw
// recovery reason is mapped to a short user-safe phrase.

export interface RawSelfCorrectionEntry {
  correctionChangedOutcome?: boolean;
  recoveryReason?: string | null;
  rejectedFraming?: string | null;
}

const REJECTED_PREFIX = "What I rejected before settling here: ";

const RECOVERY_REASON_TO_PUBLIC: Array<{ re: RegExp; phrase: string }> = [
  { re: /scaffold/i, phrase: "an empty/structurally-incomplete framing" },
  { re: /missing.*element/i, phrase: "a framing that left out the substantive content" },
  { re: /ambig/i, phrase: "an ambiguous reading of the question" },
  { re: /reclassif|task.*type|type.*change/i, phrase: "an off-target reading of what you were asking for" },
  { re: /empty|blank|insufficient/i, phrase: "a thin framing of the question" },
];

function mapRecoveryReason(reason: string): string | null {
  for (const m of RECOVERY_REASON_TO_PUBLIC) {
    if (m.re.test(reason)) return m.phrase;
  }
  return null;
}

export function emitSelfCorrectionEntries(
  raw: RawSelfCorrectionEntry | null | undefined,
): string[] {
  if (!raw || raw.correctionChangedOutcome !== true) return [];
  // Prefer an explicit rejected-framing summary if the producer supplied one.
  const explicit = raw.rejectedFraming ? sanitizeOrDrop(raw.rejectedFraming) : null;
  if (explicit) return [`${REJECTED_PREFIX}${explicit}`];
  // Otherwise map from the recovery reason.
  if (raw.recoveryReason) {
    const mapped = mapRecoveryReason(raw.recoveryReason);
    if (mapped) return [`${REJECTED_PREFIX}${mapped}`];
  }
  return [];
}

// ── Inevitability → "Why other paths collapse" ─────────────────────────
//
// Only emitted when the inevitability evaluator actually concluded that
// other paths collapse. We express the dominant constraint in plain
// language without naming the evaluator or its criteria.

export interface RawInevitabilityEntry {
  decisionInevitable?: boolean;
  inevitabilityReason?: string | null;
  dominantConstraintSummary?: string | null;
}

const INEVITABILITY_PREFIX = "Why other paths collapse here: ";

export function emitInevitabilityEntries(
  raw: RawInevitabilityEntry | null | undefined,
): string[] {
  if (!raw || raw.decisionInevitable !== true) return [];
  const candidate = raw.dominantConstraintSummary || raw.inevitabilityReason;
  if (!candidate) return [];
  // Strip canned prefixes the evaluator emits.
  const stripped = String(candidate).replace(/^Decision inevitable:\s*/i, "").trim();
  const cleaned = sanitizeOrDrop(stripped);
  if (!cleaned) return [];
  return [`${INEVITABILITY_PREFIX}${cleaned}`];
}

// ── Aggregate ──────────────────────────────────────────────────────────
//
// Convenience wrapper called by the public-response endpoint. Takes the
// raw payloads pulled from session state and returns a partial of
// InternalAssessment with the shadow fields populated. Caller spreads it
// over the assessment.

export interface ShadowEmissionInputs {
  constraints?: Array<RawConstraintEntry | string> | null;
  contradictions?: RawContradictionEntry[] | null;
  groundingSources?: string[] | null;
  insufficiencyGaps?: string[] | null;
  selfCorrection?: RawSelfCorrectionEntry | null;
  inevitability?: RawInevitabilityEntry | null;
}

export function buildShadowAssessmentFields(
  inputs: ShadowEmissionInputs,
): Partial<InternalAssessment> {
  const out: Partial<InternalAssessment> = {};
  const constraints = emitConstraintEntries(inputs.constraints);
  if (constraints.length > 0) out.extractedConstraints = constraints;
  const tensions = emitContradictionEntries(inputs.contradictions);
  if (tensions.length > 0) out.internalTensions = tensions;
  const grounding = emitGroundingEntries(inputs.groundingSources);
  if (grounding.length > 0) out.groundingSources = grounding;
  const insufficiency = emitInsufficiencyEntries(inputs.insufficiencyGaps);
  if (insufficiency.length > 0) out.insufficiencyNotes = insufficiency;
  const corrections = emitSelfCorrectionEntries(inputs.selfCorrection);
  if (corrections.length > 0) out.rejectedAlternatives = corrections;
  const inevitability = emitInevitabilityEntries(inputs.inevitability);
  if (inevitability.length > 0) out.inevitabilityNotes = inevitability;
  return out;
}

/** Test-only export of the hidden-token list for parity with leak tests. */
export const __HIDDEN_TOKEN_PATTERNS_FOR_TESTS = HIDDEN_TOKEN_PATTERNS;
