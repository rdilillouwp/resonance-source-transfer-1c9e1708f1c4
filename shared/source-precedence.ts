// ═══════════════════════════════════════════════════════════════════════════
// SOURCE PRECEDENCE — Task #1140
//
// Helpers for the public-response source-selection ladder. The runtime
// must pick the body it surfaces using a strict, generalised ordering;
// every selection point shares these helpers so the ordering can never
// drift.
//
// Final source ordering (strict):
//   1. safe substantive synthesized output
//   2. safe substantive baseline output
//   3. safe substantive advisory recovery output
//   4. constrained no-claim / refusal envelope (only when 1–3 are unavailable)
//
// "Substantive-safe" means the body, after sanitization + local repair:
//   - is at least MIN_SUBSTANTIVE_CHARS chars long, OR is a clean
//     concise factual phrase (the "Paris is the capital of France." case)
//   - is NOT the canned "I can't release a reliable answer" envelope
//   - is NOT empty, headers-only, or only internal markers
//   - has no unrepaired banned phrases or banned internal tokens
//
// Pure module: no I/O, no DB, safe on the client. Idempotent.
// ═══════════════════════════════════════════════════════════════════════════

import { sanitizePublicOutput } from "./sanitize-public-output";

/** Minimum chars required for a body to count as "substantive" without
 *  qualifying for the concise factual exemption. Master spec §4 + Task
 *  #1140 spec — drives the ≥300 cutoff. */
export const MIN_SUBSTANTIVE_CHARS = 300;

/** Maximum chars for the concise-factual exemption. Above this we expect
 *  a normal full-length answer or we route to the substantive path. The
 *  cutoff is generous so we never reject a clean short factual answer. */
const CONCISE_FACTUAL_MAX_CHARS = 240;

/** Verbatim text emitted by `buildWithheldFinalAnswer` when the resolver
 *  hits the empty/invalid branch. Kept here as a literal so we can
 *  detect it after a body has been re-sanitized + re-spaced. */
export const CANNED_NO_USABLE_ANSWER_LEAD = "I can't release a reliable answer for this.";

const CANNED_NO_USABLE_ANSWER_WHY_FRAGMENT = "the run did not produce a usable answer body";
const CANNED_NO_USABLE_ANSWER_NEED_FRAGMENT = "successful re-run, or additional context";

/** Architect-fix (Task #1140 2026-04-28): when a banned-language /
 *  naked-estimate predicate returns a hit object that carries a
 *  `match` string (the convention used by `containsBannedLanguage` /
 *  `containsNakedEstimate`), pull that match out for the
 *  `[PUBLIC-FALLBACK]` log. Predicates that return a bare truthy
 *  value get `null` (no localized trigger). The match is truncated
 *  to 80 chars at the log site, not here, so callers see the full
 *  literal token if they need to compare against the source. */
function extractMatchString(hit: unknown): string | null {
  if (hit && typeof hit === "object" && "match" in hit) {
    const m = (hit as { match?: unknown }).match;
    if (typeof m === "string" && m.length > 0) return m;
  }
  return null;
}

/** Normalize a body for envelope comparison: strip BLOCK_* markers,
 *  collapse whitespace, lowercase. Pure. */
function normalizeForCompare(body: string): string {
  return sanitizePublicOutput(body)
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** True ⇔ `body` is the canned "I can't release a reliable answer for
 *  this." withhold envelope (or a near-equal whitespace variant). The
 *  detector is intentionally tight — it matches the lead sentence AND
 *  one of the two structural fragments to avoid catching real prose
 *  that merely happens to discuss the system being unable to answer. */
export function isCannedNoUsableAnswerEnvelope(body: string | null | undefined): boolean {
  if (!body) return false;
  const normalized = normalizeForCompare(body);
  if (normalized.length === 0) return false;
  if (!normalized.startsWith(CANNED_NO_USABLE_ANSWER_LEAD.toLowerCase())) return false;
  return (
    normalized.includes(CANNED_NO_USABLE_ANSWER_WHY_FRAGMENT) ||
    normalized.includes(CANNED_NO_USABLE_ANSWER_NEED_FRAGMENT)
  );
}

/** True ⇔ `body` looks like a clean, concise factual answer that is
 *  shorter than `MIN_SUBSTANTIVE_CHARS` but still publishable on its
 *  own. We require: (a) length ≤ CONCISE_FACTUAL_MAX_CHARS, (b) at least
 *  one full sentence (ends with `.`, `!`, `?`), (c) no headers-only
 *  shape (no `\n\n` paragraph breaks, no all-caps section labels), and
 *  (d) at least three word characters so we never accept a single-word
 *  fragment. The exemption preserves "Paris is the capital of France."
 *  while still rejecting truncated framing. */
export function isConciseFactualBody(body: string): boolean {
  const trimmed = body.trim();
  if (trimmed.length === 0) return false;
  if (trimmed.length > CONCISE_FACTUAL_MAX_CHARS) return false;
  // Must end with sentence-final punctuation.
  if (!/[.!?]\s*$/.test(trimmed)) return false;
  // No paragraph breaks → not a multi-section body.
  if (/\n\s*\n/.test(trimmed)) return false;
  // No standalone all-caps headers (lines that are 100% upper-case).
  for (const line of trimmed.split("\n")) {
    const cleaned = line.trim();
    if (cleaned.length === 0) continue;
    if (cleaned.length >= 4 && cleaned === cleaned.toUpperCase() && /[A-Z]/.test(cleaned)) {
      return false;
    }
  }
  // At least three words.
  const words = trimmed.split(/\s+/).filter(w => /\w/.test(w));
  return words.length >= 3;
}

export interface SubstantiveSafeBodyOptions {
  /** Override the default 300-char cutoff (the concise-factual exemption
   *  still applies). Tests use this to lock in the exact cutoff. */
  minChars?: number;
  /** Disable the concise-factual exemption (useful when the caller wants
   *  to require a full-length body unconditionally). */
  allowFactualConcise?: boolean;
  /** Optional banned-language predicate (defaults to none). When supplied
   *  the body is rejected if the predicate returns non-null on the
   *  sanitized + repaired text. */
  bannedLanguagePredicate?: (s: string) => unknown;
  /** Optional naked-estimate repair function. Applied AFTER sanitization
   *  but BEFORE the banned-language predicate so a repairable estimate
   *  does not cause rejection. Returns the repaired string. */
  nakedEstimateRepair?: (s: string) => string;
  /** Optional post-repair naked-estimate predicate (Task #1140 — code
   *  review fix). After `nakedEstimateRepair` runs, repairable forms
   *  (`\d+%`, naked-odds) are gone, but UN-repairable forms (verb
   *  estimates like "highly likely") may still be present. The picker
   *  must reject such bodies up-front instead of selecting them and
   *  letting the assembler collapse the response downstream. The
   *  predicate returns non-null when the body still contains a
   *  banned-by-policy unrepaired naked estimate. */
  nakedEstimatePredicate?: (s: string) => unknown;
}

export interface SubstantiveSafeBodyResult {
  ok: boolean;
  /** The body after sanitization + (optional) naked-estimate repair.
   *  When `ok` is false this is still useful for diagnostics. */
  body: string;
  /** Why the body was rejected. `null` when accepted. */
  reason:
    | null
    | "empty_after_sanitization"
    | "canned_no_usable_answer"
    | "too_short_for_substantive"
    | "concise_factual_disallowed"
    | "banned_language"
    | "unrepaired_naked_estimate";
  /** Architect-fix (Task #1140 2026-04-28) — the literal substring
   *  inside `body` that caused the rejection (when the failing rule
   *  was banned-language or unrepaired-naked-estimate and the
   *  predicate returned a `{ match }` shape). `null` for length /
   *  envelope rejections, where there is no localized trigger. The
   *  `[PUBLIC-FALLBACK]` log surfaces this verbatim so on-call can
   *  trace a destructive collapse to its exact triggering token
   *  without grepping the body. */
  trigger?: string | null;
}

/** Validate that `raw` is a substantive-safe body publishable on the
 *  public surface. Pure. Returns the sanitized + repaired text and the
 *  reason for rejection (when rejected). */
export function isSubstantiveSafeBody(
  raw: string | null | undefined,
  opts: SubstantiveSafeBodyOptions = {},
): SubstantiveSafeBodyResult {
  const minChars = opts.minChars ?? MIN_SUBSTANTIVE_CHARS;
  const allowConcise = opts.allowFactualConcise ?? true;

  const sanitized = sanitizePublicOutput(raw ?? "");
  if (sanitized.length === 0) {
    return { ok: false, body: "", reason: "empty_after_sanitization" };
  }

  // Repair naked estimates BEFORE the canned-envelope check so a
  // repaired body isn't accidentally compared against the envelope with
  // labels embedded.
  const repaired = opts.nakedEstimateRepair ? opts.nakedEstimateRepair(sanitized) : sanitized;

  if (isCannedNoUsableAnswerEnvelope(repaired)) {
    return { ok: false, body: repaired, reason: "canned_no_usable_answer" };
  }

  if (repaired.length < minChars) {
    if (allowConcise && isConciseFactualBody(repaired)) {
      // Concise factual answer survives the length gate. Still must
      // pass the banned-language check below.
    } else {
      return {
        ok: false,
        body: repaired,
        reason: allowConcise ? "too_short_for_substantive" : "concise_factual_disallowed",
      };
    }
  }

  if (opts.bannedLanguagePredicate) {
    const hit = opts.bannedLanguagePredicate(repaired);
    if (hit) {
      return {
        ok: false,
        body: repaired,
        reason: "banned_language",
        trigger: extractMatchString(hit),
      };
    }
  }

  // Task #1140 — code-review fix: reject bodies that still contain a
  // naked estimate after repair. The repair function only handles
  // `\d+%` and naked-odds; verb-style estimates ("highly likely") are
  // intentionally left for the picker to reject so the ladder advances
  // to the next source. Without this gate, an unrepairable verb
  // estimate would be selected as the winning source and then
  // collapsed downstream by the assembler — defeating the ladder.
  if (opts.nakedEstimatePredicate) {
    const hit = opts.nakedEstimatePredicate(repaired);
    if (hit) {
      return {
        ok: false,
        body: repaired,
        reason: "unrepaired_naked_estimate",
        trigger: extractMatchString(hit),
      };
    }
  }

  return { ok: true, body: repaired, reason: null };
}

// ─── Source-selection ladder ─────────────────────────────────────────────

export type PublicAnswerSource =
  | "synthesized_output"
  | "standard_output"
  | "advisory_recovery"
  | "refusal_envelope"
  | "none";

export interface PickPublicAnswerSourceInput {
  synth: string | null | undefined;
  baseline: string | null | undefined;
  advisoryRecovery?: string | null | undefined;
  /** Caller-supplied refusal text (the last resort). When omitted the
   *  picker returns `source: "none"` instead of fabricating one. */
  refusalEnvelope?: string | null;
  validatorOptions?: SubstantiveSafeBodyOptions;
}

export interface PickPublicAnswerSourceResult {
  source: PublicAnswerSource;
  /** The body to publish (already sanitized + repaired). Empty string
   *  when `source === "none"`. */
  body: string;
  /** Per-source diagnostics — captured for the [PUBLIC-FALLBACK] log. */
  diagnostics: {
    synth: SubstantiveSafeBodyResult;
    baseline: SubstantiveSafeBodyResult;
    advisoryRecovery: SubstantiveSafeBodyResult | null;
  };
}

/** Run the strict source-selection ladder. Returns the chosen source +
 *  body + per-source validation diagnostics so the caller can log a
 *  `[PUBLIC-FALLBACK]` line. Never paraphrases. */
export function pickPublicAnswerSource(
  input: PickPublicAnswerSourceInput,
): PickPublicAnswerSourceResult {
  const opts = input.validatorOptions ?? {};
  const synth = isSubstantiveSafeBody(input.synth, opts);
  const baseline = isSubstantiveSafeBody(input.baseline, opts);
  const advisoryRecovery = input.advisoryRecovery !== undefined
    ? isSubstantiveSafeBody(input.advisoryRecovery, opts)
    : null;

  const diagnostics = { synth, baseline, advisoryRecovery };

  if (synth.ok) return { source: "synthesized_output", body: synth.body, diagnostics };
  if (baseline.ok) return { source: "standard_output", body: baseline.body, diagnostics };
  if (advisoryRecovery && advisoryRecovery.ok) {
    return { source: "advisory_recovery", body: advisoryRecovery.body, diagnostics };
  }
  if (input.refusalEnvelope && input.refusalEnvelope.length > 0) {
    return { source: "refusal_envelope", body: input.refusalEnvelope, diagnostics };
  }
  return { source: "none", body: "", diagnostics };
}
