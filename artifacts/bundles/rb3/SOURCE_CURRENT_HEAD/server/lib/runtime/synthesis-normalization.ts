// ═══════════════════════════════════════════════════════════════════════════
// SYNTHESIS NORMALIZATION + CANONICAL SCHEMA — Task #910
//
// Purpose: align structure, do not punish correctness for formatting.
//
// This module owns:
//   - The single canonical synthesis output schema (CanonicalSynthesisOutput).
//   - A pre-validation normalization layer that maps known label/format drift
//     to canonical fields (e.g. "Main Risk" → primary_risk, confidence: 25 → 0.25).
//   - Structural completeness checks (field-existence, semantic non-emptiness)
//     that REPLACE brittle string-matching against headers/wording.
//   - A delivery-guarantee predicate (isSubstantivelyValid) that callers use
//     to avoid false withholds when the substance is intact.
//   - Output freezing (Object.freeze + sealed shape) to block downstream
//     mutation once a synthesis has passed normalization.
//   - Trace logging hooks for both the normalization path and the withhold
//     path — every withhold MUST emit the field that was missing and which
//     check blocked it. No silent failures.
//
// Non-negotiables (mirrored from .local/tasks/task-910.md):
//   - May NOT change protocol phase logic, validator thresholds, certification
//     rules, publication rules, decision logic, or confidence semantics.
//   - May NOT invent missing reasoning or fabricate fields. Recovery is only
//     allowed when the source-to-canonical mapping is unambiguous; ambiguous
//     cases fail legitimately.
//   - All behavior is gated behind featureFlags.synthesisNormalizationV1.
//     With the flag OFF the runtime falls back to the pre-task path.
// ═══════════════════════════════════════════════════════════════════════════

export const CANONICAL_SYNTHESIS_FIELDS = [
  "decision",
  "primary_risk",
  "reasoning",
  "reversal_condition",
  "next_action",
  "confidence",
] as const;

export type CanonicalSynthesisField = (typeof CANONICAL_SYNTHESIS_FIELDS)[number];

/**
 * The single authoritative shape every downstream consumer must read.
 * Confidence is always a normalized 0..1 float.
 */
export interface CanonicalSynthesisOutput {
  decision: string;
  primary_risk: string;
  reasoning: string;
  reversal_condition: string;
  next_action: string;
  confidence: number;
}

/**
 * Known label-to-canonical mappings. Order is significant — earlier patterns
 * are preferred when multiple headings could apply. Mappings are intentionally
 * conservative: only labels that have an unambiguous semantic equivalence to a
 * canonical field are listed.
 */
const FIELD_LABEL_MAP: Record<CanonicalSynthesisField, string[]> = {
  decision: [
    "decision",
    "recommendation",
    "verdict",
    "bottom line",
    "the decision",
    "final decision",
    "answer",
  ],
  primary_risk: [
    "primary_risk",
    "primary risk",
    "main risk",
    "key risk",
    "biggest risk",
    "top risk",
    "principal risk",
  ],
  reasoning: [
    "reasoning",
    "rationale",
    "why",
    "why this is correct",
    "why this works",
    "justification",
    "analysis",
    "explanation",
  ],
  reversal_condition: [
    "reversal_condition",
    "reversal condition",
    "what would change the answer",
    "what would change this",
    "what would reverse this",
    "would reverse the decision",
    "fragility",
    "when the answer changes",
  ],
  next_action: [
    "next_action",
    "next action",
    "what to do next",
    "next step",
    "next steps",
    "recommended action",
    "do next",
    "action",
  ],
  confidence: [
    "confidence",
    "confidence score",
    "confidence level",
  ],
};

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /^\s*(n\/?a|tbd|unknown|none|null|undefined|placeholder|todo)\s*\.?\s*$/i,
  /^\s*\[.*\]\s*$/,
  /^\s*-+\s*$/,
];

export type NormalizationStep =
  | "field_mapping"
  | "confidence_fix"
  | "confidence_clamp"
  | "field_already_canonical"
  | "field_recovered_from_label";

export interface NormalizationDiagnostic {
  field: CanonicalSynthesisField;
  step: NormalizationStep;
  fromLabel?: string;
  fromValue?: string | number;
  toValue?: string | number;
}

export interface SubstantiveValidationFailure {
  field: CanonicalSynthesisField;
  reasonCode:
    | "missing_field"
    | "empty_field"
    | "placeholder_field"
    | "invalid_confidence";
  detail: string;
}

export interface NormalizationResult {
  ok: boolean;
  output: Readonly<CanonicalSynthesisOutput> | null;
  appliedSteps: NormalizationStep[];
  diagnostics: NormalizationDiagnostic[];
  failures: SubstantiveValidationFailure[];
}

// ── Confidence fix ────────────────────────────────────────────────────────────

/**
 * Apply the confidence type fix from the task spec. Accepts numbers and
 * numeric strings (e.g. 25, "25", "0.25", "25%"). Returns { value, steps }
 * or null when the value cannot be coerced.
 *
 * This is intentionally a STRUCTURAL coercion only — confidence semantics
 * are unchanged:
 *   - Values >1 are interpreted as percentages and divided by 100.
 *   - Values are clamped to [0, 1].
 *
 * Qualitative labels ("high", "medium", etc.) are NOT mapped to numeric
 * scores here — that would be a semantic policy decision and is out of
 * scope for the boundary-hardening task. Such inputs return null and fall
 * through to the existing truth-fail path.
 */
export function normalizeConfidence(
  raw: unknown,
): { value: number; steps: NormalizationStep[] } | null {
  if (raw === null || raw === undefined) return null;
  const steps: NormalizationStep[] = [];

  let n: number | null = null;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    n = raw;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return null;
    // Only accept strings whose primary content is a number (optionally
    // followed by "%"). This avoids accidentally coercing qualitative
    // descriptions like "high" or "moderately high".
    const m = trimmed.match(/^-?\d+(?:\.\d+)?\s*%?$/);
    if (!m) return null;
    n = parseFloat(trimmed);
    if (!Number.isFinite(n)) return null;
  } else {
    return null;
  }

  // Confidence fix: percentages > 1 → fractional 0..1.
  if (n > 1) {
    n = n / 100;
    steps.push("confidence_fix");
  }
  // Clamp to [0, 1]. Also catches negatives.
  const clamped = Math.max(0, Math.min(1, n));
  if (clamped !== n) steps.push("confidence_clamp");

  return { value: clamped, steps };
}

// ── Field extraction from raw text ───────────────────────────────────────────

function stripBullet(line: string): string {
  return line.replace(/^\s*[-*•]\s*/, "").trim();
}

/**
 * Extracts a labeled field's value from raw synthesizer text. Looks for
 * lines of the form "<label>: <value>" or markdown headings followed by
 * a paragraph. Returns null when no unambiguous match is found.
 */
function extractLabeledValue(raw: string, labels: string[]): { value: string; matchedLabel: string } | null {
  const lines = raw.split(/\r?\n/);

  // Pass 1 — inline "Label: value" matches (case-insensitive, allow markdown bold).
  for (let i = 0; i < lines.length; i++) {
    const line = stripBullet(lines[i]);
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;
    const labelPart = line
      .slice(0, colonIdx)
      .replace(/[*#`]/g, "")
      .trim()
      .toLowerCase();
    if (!labels.includes(labelPart)) continue;
    let value = line.slice(colonIdx + 1).trim();
    // If the value is empty, gather the following non-empty lines until the
    // next labeled line or blank-line gap.
    if (value.length === 0) {
      const collected: string[] = [];
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j];
        if (/^\s*$/.test(next) && collected.length > 0) break;
        if (/^\s*[A-Za-z][A-Za-z _-]{0,40}:\s/.test(stripBullet(next))) break;
        if (/^\s*#{1,6}\s/.test(next)) break;
        collected.push(next.trim());
      }
      value = collected.join(" ").trim();
    }
    if (value.length > 0) return { value, matchedLabel: labelPart };
  }

  // Pass 2 — markdown heading "## Label" followed by paragraph.
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*#{1,6}\s+(.+?)\s*$/);
    if (!m) continue;
    const heading = m[1].replace(/[*`]/g, "").trim().toLowerCase();
    if (!labels.includes(heading)) continue;
    const collected: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j];
      if (/^\s*#{1,6}\s/.test(next)) break;
      if (/^\s*$/.test(next) && collected.length > 0) break;
      collected.push(next.trim());
    }
    const value = collected.join(" ").trim();
    if (value.length > 0) return { value, matchedLabel: heading };
  }

  return null;
}

function isPlaceholder(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0) return true;
  return PLACEHOLDER_PATTERNS.some((p) => p.test(trimmed));
}

// ── Public normalization entry points ────────────────────────────────────────

export interface NormalizeOptions {
  /** When provided, structured fields take precedence over raw extraction. */
  structured?: Partial<Record<CanonicalSynthesisField, unknown>>;
  /** When provided, the raw synthesizer text is parsed for labeled fields. */
  raw?: string | null;
}

/**
 * Normalize a synthesizer output into the canonical schema. Recovery is only
 * performed when mapping is unambiguous; otherwise the field is reported as a
 * substantive failure and ok=false.
 */
export function normalizeSynthesisOutput(opts: NormalizeOptions): NormalizationResult {
  const diagnostics: NormalizationDiagnostic[] = [];
  const appliedSteps: NormalizationStep[] = [];
  const failures: SubstantiveValidationFailure[] = [];
  const structured = opts.structured ?? {};
  const raw = typeof opts.raw === "string" ? opts.raw : "";

  const out: Partial<CanonicalSynthesisOutput> = {};

  // ── String fields ────────────────────────────────────────────────────────
  const stringFields: CanonicalSynthesisField[] = [
    "decision",
    "primary_risk",
    "reasoning",
    "reversal_condition",
    "next_action",
  ];

  for (const field of stringFields) {
    const labels = FIELD_LABEL_MAP[field];
    let value: string | null = null;
    let mapped = false;
    let fromLabel: string | undefined;

    // Structured input wins. Collect ALL non-empty candidates first so we
    // can detect conflicting duplicate labels (e.g. both "decision" and
    // "recommendation" present with different values). Conflicting labels
    // are an ambiguous mapping — per the "never guess" stance we fail
    // rather than recover.
    const candidates: Array<{ value: string; label: string; isCanonical: boolean }> = [];
    for (const key of Object.keys(structured)) {
      const norm = key.replace(/[*`]/g, "").trim().toLowerCase();
      const isCanonical = norm === field;
      if (!isCanonical && !labels.includes(norm)) continue;
      const v = structured[key as CanonicalSynthesisField];
      if (typeof v !== "string" || v.trim().length === 0) continue;
      candidates.push({ value: v.trim(), label: norm, isCanonical });
    }
    if (candidates.length > 0) {
      // If a canonical-name field is provided, it always wins — secondary
      // labels are treated as redundant aliases, not conflicts.
      const canonical = candidates.find(c => c.isCanonical);
      if (canonical) {
        value = canonical.value;
        diagnostics.push({ field, step: "field_already_canonical" });
        if (!appliedSteps.includes("field_already_canonical")) appliedSteps.push("field_already_canonical");
      } else {
        // No canonical key — multiple aliased candidates. If they disagree
        // on the value, the mapping is ambiguous and we refuse to guess.
        const distinctValues = new Set(candidates.map(c => c.value.toLowerCase().replace(/\s+/g, " ").trim()));
        if (distinctValues.size > 1) {
          failures.push({
            field,
            reasonCode: "missing_field",
            detail: `field "${field}" has conflicting label values: ${candidates.map(c => `"${c.label}"`).join(", ")}`,
          });
          continue;
        }
        const chosen = candidates[0];
        value = chosen.value;
        mapped = true;
        fromLabel = chosen.label;
        diagnostics.push({ field, step: "field_mapping", fromLabel: chosen.label, toValue: value });
        if (!appliedSteps.includes("field_mapping")) appliedSteps.push("field_mapping");
      }
    }

    // Fallback to raw text extraction.
    if (value === null && raw.length > 0) {
      const extracted = extractLabeledValue(raw, labels);
      if (extracted) {
        value = extracted.value;
        if (extracted.matchedLabel !== field) {
          mapped = true;
          fromLabel = extracted.matchedLabel;
          diagnostics.push({ field, step: "field_recovered_from_label", fromLabel: extracted.matchedLabel, toValue: value });
          if (!appliedSteps.includes("field_recovered_from_label")) appliedSteps.push("field_recovered_from_label");
        } else {
          diagnostics.push({ field, step: "field_already_canonical" });
          if (!appliedSteps.includes("field_already_canonical")) appliedSteps.push("field_already_canonical");
        }
      }
    }

    if (value === null) {
      failures.push({ field, reasonCode: "missing_field", detail: `field "${field}" not found in structured input or raw text` });
      continue;
    }
    if (value.trim().length === 0) {
      failures.push({ field, reasonCode: "empty_field", detail: `field "${field}" is empty${mapped ? ` (mapped from "${fromLabel}")` : ""}` });
      continue;
    }
    if (isPlaceholder(value)) {
      failures.push({ field, reasonCode: "placeholder_field", detail: `field "${field}" looks like a placeholder: ${value.slice(0, 60)}` });
      continue;
    }
    (out as Record<string, unknown>)[field] = value;
  }

  // ── Confidence ───────────────────────────────────────────────────────────
  let confidenceRaw: unknown = null;
  let confLabel: string | undefined;
  for (const key of Object.keys(structured)) {
    const norm = key.replace(/[*`]/g, "").trim().toLowerCase();
    if (norm === "confidence" || FIELD_LABEL_MAP.confidence.includes(norm)) {
      confidenceRaw = structured[key as CanonicalSynthesisField];
      confLabel = norm;
      break;
    }
  }
  if (confidenceRaw === null && raw.length > 0) {
    const ex = extractLabeledValue(raw, FIELD_LABEL_MAP.confidence);
    if (ex) {
      confidenceRaw = ex.value;
      confLabel = ex.matchedLabel;
    }
  }
  if (confidenceRaw === null || confidenceRaw === undefined) {
    failures.push({ field: "confidence", reasonCode: "missing_field", detail: "field \"confidence\" not found" });
  } else {
    const norm = normalizeConfidence(confidenceRaw);
    if (!norm) {
      failures.push({ field: "confidence", reasonCode: "invalid_confidence", detail: `confidence value could not be parsed: ${String(confidenceRaw).slice(0, 40)}` });
    } else {
      out.confidence = norm.value;
      for (const s of norm.steps) {
        diagnostics.push({ field: "confidence", step: s, fromValue: typeof confidenceRaw === "number" ? confidenceRaw : String(confidenceRaw), toValue: norm.value });
        if (!appliedSteps.includes(s)) appliedSteps.push(s);
      }
      if (confLabel && confLabel !== "confidence") {
        diagnostics.push({ field: "confidence", step: "field_mapping", fromLabel: confLabel });
        if (!appliedSteps.includes("field_mapping")) appliedSteps.push("field_mapping");
      }
    }
  }

  if (failures.length > 0) {
    return { ok: false, output: null, appliedSteps, diagnostics, failures };
  }

  // ── Freeze the canonical output ──────────────────────────────────────────
  const canonical = freezeCanonicalSynthesis(out as CanonicalSynthesisOutput);
  return { ok: true, output: canonical, appliedSteps, diagnostics, failures: [] };
}

/**
 * Freeze a canonical synthesis output so downstream consumers cannot mutate
 * or extend the object. This is the synthesis output freeze required by the
 * task — once normalization passes, the object is the authoritative final
 * synthesis and must not change.
 */
export function freezeCanonicalSynthesis(o: CanonicalSynthesisOutput): Readonly<CanonicalSynthesisOutput> {
  // Build a fresh object with only the canonical keys (drop any extras).
  const frozen: CanonicalSynthesisOutput = {
    decision: String(o.decision),
    primary_risk: String(o.primary_risk),
    reasoning: String(o.reasoning),
    reversal_condition: String(o.reversal_condition),
    next_action: String(o.next_action),
    confidence: o.confidence,
  };
  return Object.freeze(frozen);
}

// ── Substantive validation predicate ─────────────────────────────────────────

export interface SubstantiveValidationResult {
  valid: boolean;
  failures: SubstantiveValidationFailure[];
}

// Reasoning that adds no analysis beyond restating the decision is not a
// substantive justification. We compare normalized token sets to detect this.
function tokenize(s: string): string[] {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
}
function tokenSetSimilarity(a: string, b: string): number {
  const A = new Set(tokenize(a));
  const B = new Set(tokenize(b));
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / Math.min(A.size, B.size);
}

// A risk that mirrors the decision verbatim (e.g. decision="Buy", risk="Buy")
// is not a real risk analysis.
function isRiskVacuous(decision: string, risk: string): boolean {
  if (risk.trim().length < 12) return true;
  if (tokenSetSimilarity(decision, risk) > 0.9) return true;
  return false;
}

// Internal contradiction within a single field — do/don't, yes/no, etc. —
// indicates the synthesizer produced incoherent text that must not deliver.
const CONTRADICTION_PAIRS: Array<[RegExp, RegExp]> = [
  [/\bdo\b/i, /\bdon'?t\b|\bdo not\b/i],
  [/\bshould\b/i, /\bshould not\b|\bshouldn'?t\b/i],
  [/\bproceed\b/i, /\bdo not proceed\b|\bhalt\b|\bstop\b/i],
  [/\bbuy\b/i, /\bdo not buy\b|\bsell\b|\bavoid\b/i],
  [/\byes\b/i, /\bno\b/i],
  [/\brecommend\b/i, /\bcannot recommend\b|\bdo not recommend\b/i],
];
function hasInternalContradiction(text: string): boolean {
  for (const [pos, neg] of CONTRADICTION_PAIRS) {
    if (pos.test(text) && neg.test(text)) return true;
  }
  return false;
}

/**
 * Structural + substantive completeness check.
 *
 * Replaces brittle "string contains 'Decision:'" patterns with structured
 * checks against the canonical schema. Beyond presence/non-empty/non-
 * placeholder/in-range-confidence, this predicate also enforces a small set
 * of post-normalization truth checks that protect against delivering
 * structurally complete but substantively invalid outputs:
 *
 *   - Decision must not internally contradict itself (e.g. "Do X. Do not X.").
 *   - Reasoning must not duplicate the decision verbatim — it must add
 *     analysis (token-set similarity threshold).
 *   - Primary risk must be non-vacuous (not a verbatim echo of the decision,
 *     and long enough to express a risk).
 *   - Reversal condition must not contradict itself.
 *
 * These are conservative: they fire only when the failure is unambiguous,
 * mirroring the normalization layer's "never guess" stance. Decision
 * thresholds and confidence semantics are unchanged.
 */
export function isSubstantivelyValid(o: Partial<CanonicalSynthesisOutput> | null | undefined): SubstantiveValidationResult {
  const failures: SubstantiveValidationFailure[] = [];
  if (!o || typeof o !== "object") {
    for (const field of CANONICAL_SYNTHESIS_FIELDS) {
      failures.push({ field, reasonCode: "missing_field", detail: "no synthesis output provided" });
    }
    return { valid: false, failures };
  }
  for (const field of CANONICAL_SYNTHESIS_FIELDS) {
    if (field === "confidence") continue;
    const v = (o as Record<string, unknown>)[field];
    if (v === undefined || v === null) {
      failures.push({ field, reasonCode: "missing_field", detail: `field "${field}" missing` });
      continue;
    }
    if (typeof v !== "string") {
      failures.push({ field, reasonCode: "missing_field", detail: `field "${field}" is not a string` });
      continue;
    }
    if (v.trim().length === 0) {
      failures.push({ field, reasonCode: "empty_field", detail: `field "${field}" is empty` });
      continue;
    }
    if (isPlaceholder(v)) {
      failures.push({ field, reasonCode: "placeholder_field", detail: `field "${field}" is a placeholder` });
    }
  }
  const c = (o as Record<string, unknown>).confidence;
  if (typeof c !== "number" || !Number.isFinite(c) || c < 0 || c > 1) {
    failures.push({
      field: "confidence",
      reasonCode: "invalid_confidence",
      detail: `confidence must be a finite number in [0, 1]; got ${String(c)}`,
    });
  }

  // ── Structural truth checks (only when basic shape is intact) ────────────
  if (failures.length === 0) {
    const dec = String((o as Record<string, unknown>).decision);
    const rsk = String((o as Record<string, unknown>).primary_risk);
    const rsn = String((o as Record<string, unknown>).reasoning);
    const rev = String((o as Record<string, unknown>).reversal_condition);

    if (hasInternalContradiction(dec)) {
      failures.push({ field: "decision", reasonCode: "empty_field", detail: "decision contains an internal contradiction (do/don't, yes/no, etc.)" });
    }
    if (hasInternalContradiction(rev)) {
      failures.push({ field: "reversal_condition", reasonCode: "empty_field", detail: "reversal_condition contains an internal contradiction" });
    }
    if (isRiskVacuous(dec, rsk)) {
      failures.push({ field: "primary_risk", reasonCode: "placeholder_field", detail: "primary_risk is vacuous (mirrors decision or too short to be a real risk)" });
    }
    if (tokenSetSimilarity(dec, rsn) > 0.9 && rsn.trim().length < dec.trim().length * 1.5) {
      failures.push({ field: "reasoning", reasonCode: "placeholder_field", detail: "reasoning duplicates the decision without adding analysis" });
    }
  }

  return { valid: failures.length === 0, failures };
}

// ── Format-fail vs truth-fail classification ─────────────────────────────────

export type SynthesisFailureClass = "format" | "truth";

/**
 * Classifies a substantive validation failure as either a recoverable format
 * issue (handled by the normalization layer — never a withhold by itself) or
 * a non-recoverable truth issue (legitimate withhold).
 *
 * Note: this classification operates on POST-normalization state. If we got
 * here with failures, the normalization layer already attempted recovery
 * unambiguously, so any remaining missing/empty/placeholder/invalid-confidence
 * field is a genuine truth failure — never a format-only failure.
 */
export function classifyFailure(f: SubstantiveValidationFailure): SynthesisFailureClass {
  // After normalization, an invalid_confidence remaining is a truth fail
  // (the value could not be coerced into [0,1] at all). Format-class failures
  // are recovered inside normalizeSynthesisOutput and never reach this point.
  return "truth";
}

// ── Trace + withhold logging ─────────────────────────────────────────────────

export interface SynthesisTraceLog {
  raw_output?: string;
  normalized_output: CanonicalSynthesisOutput | null;
  normalization_applied: NormalizationStep[];
  validation_passed: boolean;
  withheld: boolean;
  failures?: SubstantiveValidationFailure[];
  withhold_blocking_validator?: string;
  withhold_recovery_attempted?: boolean;
  sessionId?: number | null;
}

export function emitSynthesisTrace(entry: SynthesisTraceLog): void {
  // Single structured stdout line — the audit-logger picks structured JSON
  // events up via console capture in production. Keep raw_output truncated
  // to avoid log explosions.
  const truncated = entry.raw_output && entry.raw_output.length > 4000
    ? entry.raw_output.slice(0, 4000) + "…[truncated]"
    : entry.raw_output;
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({
    event: "synthesis_normalization_trace",
    timestamp: new Date().toISOString(),
    sessionId: entry.sessionId ?? null,
    raw_output: truncated,
    normalized_output: entry.normalized_output,
    normalization_applied: entry.normalization_applied,
    validation_passed: entry.validation_passed,
    withheld: entry.withheld,
    failures: entry.failures ?? [],
    withhold_blocking_validator: entry.withhold_blocking_validator ?? null,
    withhold_recovery_attempted: entry.withhold_recovery_attempted ?? false,
  }));
}
