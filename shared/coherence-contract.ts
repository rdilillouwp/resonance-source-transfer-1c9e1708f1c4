// Task #933: Master coherence contract.
//
// Single source of truth for the system-wide decision-output schema enforced
// by the coherence resolver (`server/lib/runtime/coherence-resolver.ts`).
//
// Every finalized session — across synthesis, R6, certification, publication,
// and the public viewer — MUST resolve to exactly one of three states:
//   certified | advisory | withheld
// with a reason from the matching enum below. There is no fourth state, no
// "partial certification", no parallel truth source.
//
// This module re-exports the canonical PublicationState / PublicationReasonCode
// types from `publication-contract.ts` so the publication gate, the resolver,
// the persistence layer, and every consumer surface read from one place.
// Adding a new state or reason MUST happen here first; downstream switches
// will fail to typecheck until they handle the new variant.

export {
  PUBLICATION_STATES,
  PUBLICATION_REASON_CODES,
  PUBLICATION_TRUST_COPY,
  WITHHOLD_REASON_USER_LINES,
  withholdReasonLine,
  CERTIFICATE_REQUIRED_FIELD_KEYS,
  assertNoOperatorLanguage,
  type PublicationState,
  type PublicationReasonCode,
  type SynthValidationState,
  type CertificateRequiredFieldKey,
} from "./publication-contract";

// ─── R6 outcome reasons ────────────────────────────────────────────────────
// Persisted in `sessions.r6_outcome_reason`. Captures what the early R6
// validation found before the publication decision was made.
export const R6_OUTCOME_REASONS = [
  "passed",
  "schema_mismatch",
  "missing_field",
  "malformed_field",
  "not_evaluated",
] as const;
export type R6OutcomeReason = (typeof R6_OUTCOME_REASONS)[number];

// ─── Advisory reason enum ──────────────────────────────────────────────────
// Persisted in `sessions.advisory_reason`. Set when, and only when,
// publication_state === "advisory" — value is the dispositive cause:
//   - structural_validation_only — only the field-projection / validator
//     check at the structural layer flagged a gap
//   - publication_boundary_only  — only the publication-boundary check
//     flagged a gap (no analytical defect)
//   - none                       — used by callers that set the column on
//     non-advisory rows to "none" rather than NULL (back-compat helper)
export const ADVISORY_REASONS = [
  "structural_validation_only",
  "publication_boundary_only",
  "none",
] as const;
export type AdvisoryReason = (typeof ADVISORY_REASONS)[number];

// ─── Withhold reason enum ──────────────────────────────────────────────────
// Persisted in `sessions.withhold_reason`. Set when, and only when,
// publication_state === "withheld". Otherwise null.
//
// Order mirrors the deterministic blocker precedence used by the coherence
// resolver — the first matching cause wins; the resolver never blends causes.
export const WITHHOLD_REASONS = [
  "safety",
  "contradiction",
  "missing_core_content",
  "malformed_output",
  "other",
] as const;
export type WithholdReason = (typeof WITHHOLD_REASONS)[number];

// ─── Coherence contract version ────────────────────────────────────────────
// Stamped into `adaptive_intelligence.coherenceContractVersion` whenever the
// coherence resolver writes a canonical record. The 30-day backfill uses this
// stamp to short-circuit idempotently: a session already at the current
// version is left untouched.
export const COHERENCE_CONTRACT_VERSION = "v1.0.0" as const;

// ─── Telemetry buckets ─────────────────────────────────────────────────────
// Bucket names emitted by the coherence resolver for monitoring. Kept here so
// the dashboard / alerting layer reads the same string set as the producer.
export const COHERENCE_TELEMETRY_BUCKETS = {
  R6_OUTCOME: "R6_outcome",
  PUBLICATION_OUTCOME: "publication_outcome",
} as const;

// ─── Coherence decision shape ──────────────────────────────────────────────
import type {
  PublicationState,
} from "./publication-contract";

/**
 * Task #1058 — V2 single-truth refactor.
 *
 * The coherence resolver no longer carries terminal truth. Under V2 the
 * canonical `resolveTerminalOutcome` chokepoint owns the publication-state
 * tuple (publicationState, publicationReasonCode, synthValidationState,
 * missingCertificateFields). This decision now exposes ONLY contradiction
 * signals — the inputs callers need to either (a) feed into the chokepoint
 * for telemetry, or (b) emit operator-facing rationale strings.
 *
 * Callers that need the publication-state tuple MUST call
 * `decidePublicationState` (the underlying pure engine) directly, OR — under
 * V2 — read the persisted columns the chokepoint stamps. There is no third
 * truth source.
 */
export interface CoherenceDecision {
  /** Result of early R6 validation (before publication decision). */
  r6OutcomeReason: R6OutcomeReason;
  /** Set iff the underlying publication-state engine resolved to "advisory";
   *  otherwise null. Operator-facing only — does NOT carry truth. */
  advisoryReason: AdvisoryReason | null;
  /** Set iff the underlying publication-state engine resolved to "withheld";
   *  otherwise null. Operator-facing only — does NOT carry truth. */
  withholdReason: WithholdReason | null;
  /** Operator-facing rationale (NOT user-facing — use PUBLICATION_TRUST_COPY). */
  rationale: string;
  /** Contract version stamp for backfill / drift detection. */
  contractVersion: typeof COHERENCE_CONTRACT_VERSION;
}

/**
 * Hard invariant enforced at every write site. Throws when the (state,
 * advisoryReason, withholdReason) tuple is logically incoherent. This is the
 * compile-friendly runtime guard that closes the "degraded + certified"
 * class of bugs Task #933 exists to eliminate. Caller supplies the state
 * separately (Task #1058: the decision no longer carries it).
 */
export function assertCoherenceInvariant(d: {
  publicationState: PublicationState;
  advisoryReason: AdvisoryReason | null;
  withholdReason: WithholdReason | null;
}): void {
  switch (d.publicationState) {
    case "certified":
    case "grounded_certified":
      if (d.advisoryReason !== null || d.withholdReason !== null) {
        throw new Error(
          `[coherence-contract] certified state cannot carry advisoryReason='${d.advisoryReason}' or withholdReason='${d.withholdReason}'`,
        );
      }
      return;
    case "advisory":
      if (d.advisoryReason === null) {
        throw new Error(
          `[coherence-contract] advisory state requires advisoryReason`,
        );
      }
      if (d.withholdReason !== null) {
        throw new Error(
          `[coherence-contract] advisory state cannot carry withholdReason='${d.withholdReason}'`,
        );
      }
      return;
    case "withheld":
      if (d.withholdReason === null) {
        throw new Error(
          `[coherence-contract] withheld state requires withholdReason`,
        );
      }
      if (d.advisoryReason !== null) {
        throw new Error(
          `[coherence-contract] withheld state cannot carry advisoryReason='${d.advisoryReason}'`,
        );
      }
      return;
    default: {
      const _exhaustive: never = d.publicationState;
      throw new Error(`[coherence-contract] unknown publicationState: ${_exhaustive}`);
    }
  }
}
