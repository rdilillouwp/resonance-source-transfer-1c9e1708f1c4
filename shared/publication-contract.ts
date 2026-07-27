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
//
// Task #993: PublicationState is now a re-export of the canonical
// `TerminalState` from `shared/terminal-state.ts`. Same string values,
// same bytes on the wire — only the source of truth changed.

import { TERMINAL_STATES, type TerminalState } from "./terminal-state";

export const PUBLICATION_STATES = TERMINAL_STATES;
export type PublicationState = TerminalState;

export const PUBLICATION_REASON_CODES = [
  "CERTIFIED",
  "ADVISORY_R6_FIELD_PROJECTION_GAP",
  // Task #999: dedicated code for Task #995 decision-recovery escapes.
  // Distinguishes ambiguity-routed advisories from R6 field-projection gap
  // advisories on every analytics surface, while leaving the legacy R6 code
  // in place for backward-compat reads of historical sessions.
  "ADVISORY_AMBIGUITY_ROUTED",
  // Task #1016: trust-degradation demotion. Substantive output is present,
  // but a trust signal (certification forbidden, force-degraded, or required
  // phase degradation) demoted the certified path to advisory.
  "ADVISORY_TRUST_DEGRADED",
  // Task #1062: phase-gate advisory recovery exhausted. The hard-phase-gate
  // fired N times for the same session and recovery succeeded each time, but
  // session.status was never marked terminal so the outer caller kept
  // re-entering. The cap forces a terminal advisory routing instead of
  // letting the loop fall through to route_failed.
  "ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED",
  // Task #1244: verified-phase rescue rung delivered the body. The
  // `synthesizedOutput` was empty but the resolver promoted a substantive
  // verified-phase audit-log body via the dedicated `verified_phase_output`
  // source. Released as advisory (not certified) since the synth path did
  // not produce; the verified-phase body still cleared every existing
  // resolver gate (non-deliverable scan, candidate contract, route policy).
  "ADVISORY_VERIFIED_PHASE_RESCUE",
  // Task #898: Decision Validity Certifier (constraint synthesis validator)
  // returned not_certified. The session's four-stage constraint validator
  // explicitly failed the output — the run is released as advisory rather
  // than certified so the verified badge only appears when the certifier
  // actually confirmed the output meets every structural gate.
  "ADVISORY_DVC_NOT_CERTIFIED",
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
//
// Task #1736 — labels and lines updated to lead with utility, not classification.
// Internal code values (certified/advisory/withheld) are unchanged.

export const PUBLICATION_TRUST_COPY = {
  certified: {
    badge: "Strongly Supported",
    line: "Available evidence strongly favors a specific conclusion.",
  },
  advisory: {
    badge: "Decision Support",
    line:
      "The reasoning is strong. The outcome depends on factors that cannot be determined in advance.",
    header:
      "Decision Support — reasoning is strong but more than one outcome remains possible.",
    footer:
      "Use this as decision support. Add more context to strengthen the conclusion.",
  },
  withheld: {
    badge: "Held back",
    line:
      "More context would help reach a reliable conclusion. This reflects the situation, not the question.",
  },
} as const;

// ─── Withhold reason → user-facing line (Task #940) ────────────────────────
// One short, sanitized "why we held this back" line per withhold-reason
// surfaced by the publication gate. Keys cover BOTH:
//
//   1. The canonical `WithholdReason` enum from `shared/coherence-contract.ts`
//      that's persisted on `sessions.withhold_reason`:
//        safety, contradiction, missing_core_content, malformed_output, other
//
//   2. The structured 403 reason codes the gate emits on the public
//      `/view` and `/verify` surfaces (Task #940 contract):
//        safety_block, cross_phase_contradiction, decision_enforcement,
//        missing_core_output, malformed_output, structural_failure,
//        infrastructure_failure
//
// Both code sets resolve to the same user-voice line for the matching
// cause so the public page surfaces a consistent "why we held this back"
// message regardless of which code the server side emits. Each line is
// verified at module load by `assertNoOperatorLanguage`.
export const WITHHOLD_REASON_USER_LINES = {
  // Structured 403 codes (Task #940 contract).
  safety_block:
    "We held this back because the question crossed a safety boundary we don't release answers on.",
  cross_phase_contradiction:
    "We held this back because parts of the reasoning didn't agree with each other, so we couldn't stand behind a single call.",
  decision_enforcement:
    "We held this back because the reasoning didn't land on a single, defensible call we could publish.",
  missing_core_output:
    "We held this back because the reasoning was missing the core pieces an answer needs.",
  malformed_output:
    "We held this back because the answer didn't come back in a shape we could trust.",
  structural_failure:
    "We held this back because the underlying reasoning didn't hold together end to end.",
  infrastructure_failure:
    "We held this back because something on our side got in the way of finishing the run.",
  // Task #1380: ethics/tradeoff sessions where the synthesis reached a
  // preliminary conclusion but could not produce a single definitive answer.
  // This is distinct from a structural failure — the question is valid.
  ethics_decision_boundary:
    "This is a nuanced question with competing considerations. Our analysis produced a preliminary response but could not reach a single definitive conclusion.",
  // Canonical persisted `WithholdReason` enum aliases.
  safety:
    "We held this back because the question crossed a safety boundary we don't release answers on.",
  contradiction:
    "We held this back because parts of the reasoning didn't agree with each other, so we couldn't stand behind a single call.",
  missing_core_content:
    "We held this back because the reasoning was missing the core pieces an answer needs.",
  other:
    "We held this back because something in the reasoning didn't clear the bar we set for a confident call.",
} as const;

export type WithholdReasonKey = keyof typeof WITHHOLD_REASON_USER_LINES;

/**
 * Resolve the user-facing "why we held this back" line for a given
 * withhold-reason code. Accepts either the structured 403 codes or the
 * canonical persisted `WithholdReason` enum. Unknown / null codes fall
 * back to the generic `other` line so the surface always renders
 * something safe.
 */
export function withholdReasonLine(
  reason: WithholdReasonKey | string | null | undefined,
): string {
  if (reason && Object.prototype.hasOwnProperty.call(WITHHOLD_REASON_USER_LINES, reason)) {
    return WITHHOLD_REASON_USER_LINES[reason as WithholdReasonKey];
  }
  return WITHHOLD_REASON_USER_LINES.other;
}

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
for (const [reason, line] of Object.entries(WITHHOLD_REASON_USER_LINES)) {
  assertNoOperatorLanguage(line, `withhold_reason.${reason}`);
}
