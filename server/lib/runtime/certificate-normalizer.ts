/**
 * Task #897 follow-up — Certificate Normalizer.
 *
 * Surgical fix for the Lodge-class failure where a substantive
 * synthesized answer was being withheld because the synthesizer
 * emitted `confidence` on the wrong scale (e.g. `25` meaning 25%)
 * instead of the canonical fractional form (`0.25`). R6's per-field
 * validator requires `confidence ∈ [0,1]`, so an off-scale value
 * fired R6 and the delivery branch withheld the answer with a
 * generic apology.
 *
 * This module sits between the certificate field projection
 * (`projectCertificateRequiredFields`) and the cross-phase referee
 * snapshot. It normalizes the map so R6 evaluates the canonical
 * form. It does NOT loosen R6 — true contradictions and missing
 * core fields still withhold; only certificate-quality issues
 * (format / scale drift) are repaired here.
 *
 * Strict scope:
 *  - Pure function, no I/O, no LLM, no fuzzy parsing of prose.
 *  - Only normalizes `confidence` numerically; string fields are
 *    passed through unchanged.
 *  - Returns structured issue metadata so the caller can attach it
 *    to audit logs without changing R6 behavior.
 *
 * Confidence rules (from spec):
 *   0.25     → 0.25
 *   25       → 0.25         (0..100 scale → fractional)
 *   "25"     → 0.25
 *   "25%"    → 0.25
 *   1        → 1.0
 *   0        → 0.0
 *   null/undefined/""    → omitted (R6 will then fail with the
 *                          canonical "got undefined" reason and
 *                          publication-state routes that to
 *                          ADVISORY when core fields are present)
 *   "unknown"/non-numeric → omitted (same path)
 */

import type { CertificateRequiredFieldsMap } from "./certificate-required-fields";

export type CertificateNormalizationIssueCode =
  | "confidence_scaled_from_percent"
  | "confidence_parsed_from_string"
  | "confidence_unparseable"
  | "confidence_out_of_range";

export interface CertificateNormalizationIssue {
  field: "confidence";
  code: CertificateNormalizationIssueCode;
  before: unknown;
  after: number | null;
  note: string;
}

export interface CertificateNormalizationResult {
  fields: CertificateRequiredFieldsMap;
  issues: CertificateNormalizationIssue[];
  /** True iff the normalizer changed any field value. */
  changed: boolean;
}

/**
 * Canonicalize a single confidence value to a finite number in
 * [0, 1] when possible, or `null` when the value cannot be parsed.
 * Returns the structured issue that explains what was done.
 */
export function normalizeConfidence(
  raw: unknown,
): { value: number | null; issue: CertificateNormalizationIssue | null } {
  if (raw === null || raw === undefined) {
    return { value: null, issue: null };
  }

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return { value: null, issue: null };
    const hadPercent = trimmed.endsWith("%");
    const numericPart = hadPercent ? trimmed.slice(0, -1).trim() : trimmed;
    const parsed = Number(numericPart);
    if (!Number.isFinite(parsed)) {
      return {
        value: null,
        issue: {
          field: "confidence",
          code: "confidence_unparseable",
          before: raw,
          after: null,
          note: `confidence string "${raw}" is not numeric — dropped`,
        },
      };
    }
    const scaled = hadPercent || (parsed > 1 && parsed <= 100) ? parsed / 100 : parsed;
    return clampWithIssue(scaled, raw, "confidence_parsed_from_string");
  }

  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      return {
        value: null,
        issue: {
          field: "confidence",
          code: "confidence_unparseable",
          before: raw,
          after: null,
          note: `confidence is not a finite number — dropped`,
        },
      };
    }
    // Idempotency: if raw is already in [0, 1] (and not exactly 0.0 or 1.0 which might be percent),
    // treat as already normalized. Only divide by 100 if raw > 1 (e.g. 25 -> 0.25).
    // Note: 1.0 is ambiguous (100% or 1.0), but in this domain 1.0 usually means 100%.
    // We treat values <= 1.0 as already normalized fractions.
    if (raw > 1 && raw <= 100) {
      return clampWithIssue(raw / 100, raw, "confidence_scaled_from_percent");
    }
    return clampWithIssue(raw, raw, null);
  }

  return {
    value: null,
    issue: {
      field: "confidence",
      code: "confidence_unparseable",
      before: raw,
      after: null,
      note: `confidence has unsupported type ${typeof raw} — dropped`,
    },
  };
}

function clampWithIssue(
  value: number,
  before: unknown,
  scaleCode: CertificateNormalizationIssueCode | null,
): { value: number | null; issue: CertificateNormalizationIssue | null } {
  if (value < 0 || value > 1) {
    return {
      value: null,
      issue: {
        field: "confidence",
        code: "confidence_out_of_range",
        before,
        after: null,
        note: `confidence ${value} outside [0,1] after normalization — dropped`,
      },
    };
  }
  if (scaleCode) {
    return {
      value,
      issue: {
        field: "confidence",
        code: scaleCode,
        before,
        after: value,
        note:
          scaleCode === "confidence_scaled_from_percent"
            ? `confidence ${before} interpreted as percent → ${value}`
            : `confidence "${String(before)}" parsed → ${value}`,
      },
    };
  }
  return { value, issue: null };
}

/**
 * Normalize a projected certificate-required-fields map prior to
 * cross-phase referee evaluation. Pure function.
 *
 * Currently only adjusts `confidence`. String fields are passed
 * through unchanged so any missing/empty values still surface to
 * R6 via the canonical "must be non-empty" reason.
 */
export function normalizeCertificateFields(
  input:
    | Partial<CertificateRequiredFieldsMap>
    | Record<string, unknown>
    | null
    | undefined,
): CertificateNormalizationResult {
  const issues: CertificateNormalizationIssue[] = [];
  const out: CertificateRequiredFieldsMap = {
    decision: stringOrEmpty(input?.["decision" as keyof typeof input]),
    primary_risk: stringOrEmpty(input?.["primary_risk" as keyof typeof input]),
    why: stringOrEmpty(input?.["why" as keyof typeof input]),
    reversal_condition: stringOrEmpty(
      input?.["reversal_condition" as keyof typeof input],
    ),
    next_action: stringOrEmpty(input?.["next_action" as keyof typeof input]),
  };

  let changed = false;
  const rawConfidence = input
    ? (input as Record<string, unknown>)["confidence"]
    : undefined;
  const { value, issue } = normalizeConfidence(rawConfidence);
  if (issue) issues.push(issue);
  if (value !== null) {
    out.confidence = value;
    if (typeof rawConfidence !== "number" || rawConfidence !== value) {
      changed = true;
    }
  } else if (rawConfidence !== undefined && rawConfidence !== null) {
    // raw was present but unparseable; map omits it (signals R6 with
    // the canonical "got undefined" reason). Mark as changed.
    changed = true;
  }

  return { fields: out, issues, changed };
}

function stringOrEmpty(v: unknown): string {
  return typeof v === "string" ? v : "";
}
