// Task #854: Single source of truth for the publication-gate contract.
// Owns the certificate field-key set (consumed by both the synthesizer-exit
// validator and the R6 cross-phase referee), the publication state model
// surfaced to clients, and the locked user-facing trust copy.
//
// IMPORTANT: User-facing strings here must NEVER contain operator/system
// language. Banned words are enforced by `assertNoOperatorLanguage` and
// covered by unit tests.

export const CERTIFICATE_REQUIRED_FIELD_KEYS = [
  "decision",
  "primary_risk",
  "why",
  "reversal_condition",
  "next_action",
  "confidence",
] as const;

export type CertificateRequiredFieldKey =
  (typeof CERTIFICATE_REQUIRED_FIELD_KEYS)[number];

// ─── Publication state model ───────────────────────────────────────────────
// Persisted explicitly on the session record so the publication outcome is
// never inferred from a tuple of legacy status flags.

export const PUBLICATION_STATES = ["certified", "advisory", "withheld"] as const;
export type PublicationState = (typeof PUBLICATION_STATES)[number];

export const PUBLICATION_REASON_CODES = [
  "CERTIFIED",
  "ADVISORY_R6_FIELD_PROJECTION_GAP",
  "WITHHELD_CROSS_PHASE_CONTRADICTION",
  "WITHHELD_DECISION_ENFORCEMENT",
  "WITHHELD_MISSING_CORE_OUTPUT",
  "WITHHELD_INFRASTRUCTURE",
  "WITHHELD_OTHER",
] as const;
export type PublicationReasonCode = (typeof PUBLICATION_REASON_CODES)[number];

export type SynthValidationState =
  | "passed"
  | "passed_after_repair"
  | "field_projection_gap"
  | "core_fields_missing"
  | "not_evaluated";

// ─── Locked user-facing trust copy (Task #854 §13) ─────────────────────────
// Hard-coded constants. Banned: error, failed, malformed, invalid, system,
// pipeline, schema, validator, precondition (case-insensitive whole words).

export const PUBLICATION_TRUST_COPY = {
  certified: {
    badge: "Verified analysis",
    line: "This analysis met every check before release.",
  },
  advisory: {
    badge: "Released as guidance",
    line:
      "We're sharing this as guidance rather than a verified call. The reasoning is intact, but a final cross-check could not confirm every supporting field, so please weigh it accordingly.",
    header:
      "Guidance — not a fully verified call. The reasoning below is the model's best read; a final cross-check could not confirm every supporting field.",
    footer:
      "Treat this as guidance. If you want a verified call, ask a follow-up with the missing context.",
  },
  withheld: {
    badge: "Held back",
    line:
      "We chose not to publish a recommendation here. The available reasoning did not clear the bar we set for a confident call. You can rephrase or add context and try again.",
  },
} as const;

const BANNED_WORDS = [
  "error",
  "failed",
  "malformed",
  "invalid",
  "system",
  "pipeline",
  "schema",
  "validator",
  "precondition",
];

const BANNED_PATTERN = new RegExp(
  `\\b(${BANNED_WORDS.join("|")})\\b`,
  "i",
);

export function assertNoOperatorLanguage(text: string, label = "copy"): void {
  const m = BANNED_PATTERN.exec(text);
  if (m) {
    throw new Error(
      `[publication-contract] ${label} contains banned operator word: "${m[1]}"`,
    );
  }
}

// Self-check at module load — fails fast in dev/test if copy drifts.
for (const [k, v] of Object.entries(PUBLICATION_TRUST_COPY)) {
  for (const [field, value] of Object.entries(v)) {
    assertNoOperatorLanguage(value as string, `${k}.${field}`);
  }
}
