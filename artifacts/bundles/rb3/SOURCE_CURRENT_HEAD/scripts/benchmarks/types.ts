// ═══════════════════════════════════════════════════════════════════════════
// Canonical benchmark report schema — Task #912.
//
// Frozen: any downstream task that wants to add fields must bump
// REPORT_SCHEMA_VERSION and update the diff tool. Never silently extend
// this type — downstream baselines are pinned to a specific schema_version
// and silent shape changes break the contract.
// ═══════════════════════════════════════════════════════════════════════════

// Task #1171 — bumped from 1.1.0 → 1.2.0 to add the optional
// `pipeline_structural_fields` block to PerRunRecord. The block records the
// canonical pipeline-invariant signals (publication state, withhold causes,
// chosen source, candidate count, body↔envelope coherence, etc.) so the
// bench harness can apply the I1–I8 invariant checker (see
// scripts/benchmarks/bench-pipeline-invariants.ts) and the structural
// comparator (scripts/benchmarks/structural-comparator.ts). Old captures
// without the block remain readable; the checker treats absent fields as
// "not_observable" rather than as violations.
//
// Task #1178 — bumped from 1.2.0 → 1.3.0 because
// `pipeline_structural_fields.suppressed_candidates_count` is now sourced
// from the public `/status` payload (see Task #1178's redacted exposure)
// rather than always-null. The field shape did not change; only its
// observability did. Existing baselines that recorded `null` for this
// field stay readable — the I9 checker treats null as "not_observable" —
// but a re-baseline against a server with the new exposure is required
// to actually exercise I9 violations.
export const REPORT_SCHEMA_VERSION = "1.3.0";

export type ComplexityTier = "light" | "medium" | "heavy";
export type FixtureMode = "Analyze" | "Express";

export interface FixtureSpec {
  id: string;
  prompt_file: string;
  route: string;
  complexity_tier: ComplexityTier;
  mode: FixtureMode;
}

export interface FixtureIndex {
  fixtures_version: string;
  description: string;
  fixtures: FixtureSpec[];
  expected_answer_shape: {
    schema_validity: string;
    required_synthesis_fields: string[];
    no_exact_text_match: boolean;
    rationale: string;
  };
}

/**
 * Per-phase timing record. Field presence is required even when a value
 * is unknown — write `null` rather than omit so the report shape stays
 * deterministic across versions.
 */
export interface PhaseTimingRecord {
  phase_id: string;
  cognitive_duration_ms: number | null;
  llm_duration_ms: number | null;
  validation_duration_ms: number | null;
  /** Task #2699 — provider-slot acquisition wait time in milliseconds. */
  queue_wait_ms: number | null;
  /** Task #2699 — total retry backoff sleep time across all attempts. */
  retry_backoff_ms: number | null;
  total_phase_duration_ms: number | null;
}

/**
 * Canonical final report object — the structural representation of the
 * delivered output that the diff tool compares. Wording fields (raw prose)
 * are intentionally omitted so prose drift cannot trigger diff failures.
 */
export interface CanonicalFinalReport {
  required_fields_present: {
    core_read_or_decision: boolean;
    reasoning_substance: boolean;
    confidence_band: boolean;
    publication_outcome: boolean;
  };
  validator_outcomes: Array<{ phase_id: string; passed: boolean }>;
  delivery_tier: string | null;
  /**
   * Task #924 — canonical three-tier delivery assessment recorded at
   * capture time. Mirrors the per-run `terminal_assessment` field; kept on
   * the canonical report so the diff tool can compare structural tier
   * outcomes without reaching into the per-run envelope. `null` on legacy
   * captures from before schema_version 1.1.0.
   */
  terminal_assessment: {
    delivery_tier: "certified" | "advisory" | "withheld";
    usable_answer_exists: boolean;
    certification_passed: boolean;
  } | null;
  publication_outcome: "certified" | "advisory" | "withheld" | "unknown";
  confidence_band: "high" | "medium" | "low" | "unknown";
  core_risk_present: boolean;
  reasoning_present: boolean;
  next_action_present: boolean;
}

export interface PerRunRecord {
  schema_version: string;
  fixture_id: string;
  route: string;
  complexity_tier: ComplexityTier;
  mode: FixtureMode;
  fixtures_version: string;
  git_sha: string;
  captured_at_iso: string;
  total_duration_ms: number;
  phase_timings: PhaseTimingRecord[];
  retry_count: number;
  timeout_count: number;
  continuation_count: number;
  delivery_tier: string | null;
  canonical_final_report: CanonicalFinalReport;
  /**
   * Records the kill-switch env-flag set under which the run was captured.
   * Empty object means "no optimization flags applied".
   */
  kill_switches_active: Record<string, string>;
  /**
   * Marks scaffold (un-captured) records so the diff tool refuses to use
   * them as a baseline. Real captures must set this to "captured".
   */
  capture_status: "captured" | "scaffold_pending_regeneration";
  capture_error?: string;
  /**
   * Task #1171 — structural pipeline-invariant snapshot captured directly
   * from the running server's terminal-outcome surface (`/api/public/status`
   * + `/api/sessions/:id/public-response`). This block is the input to the
   * I1–I8 bench invariant checker and to the structural comparator. Every
   * field is nullable: when a signal is not observable from the public
   * surfaces (e.g. `suppressed_candidates_count`, which is admin-only by
   * design) the field stays `null` and the I-checker emits an
   * informational "not_observable" note rather than a violation. Absent on
   * legacy captures from before schema_version 1.2.0 — the checker and
   * comparator both tolerate the missing block.
   */
  pipeline_structural_fields?: PipelineStructuralFields | null;
  /**
   * Task #1171 — list of I1–I8 violations detected by the bench invariant
   * checker against this captured run's `pipeline_structural_fields`.
   * Empty array means "all observable invariants held". Absent on legacy
   * captures from before schema_version 1.2.0.
   */
  pipeline_invariant_violations?: PipelineInvariantViolationRecord[];
}

/**
 * Task #1171 — structural pipeline snapshot captured per run.
 *
 * Field source map (live capture path):
 *   publication_state            ← /api/public/status .publicationState
 *   publication_reason_code      ← /api/public/status .publicationReasonCode
 *   withhold_reason_code         ← /api/public/status .withholdReasonCode
 *   withhold_reason_detail       ← /api/public/status .withholdReasonDetail
 *   withheld_causes              ← /api/sessions/:id/public-response .publicResponse.withheldCauses (mirrored)
 *                                  OR /api/public/status .withheldCauses (V2 view)
 *   advisory_causes              ← analogous to withheld_causes
 *   chosen_source                ← publicResponse.truthIntegrity.chosenSource
 *   candidate_count              ← publicResponse.truthIntegrity.candidateCount
 *   confidence_tier              ← publicResponse.truthIntegrity.confidenceTier
 *   fallback_used                ← publicResponse.truthIntegrity.fallbackUsed
 *   body_length                  ← length of synthesized body string
 *   body_equals_withhold_envelope ← body byte-equals CANONICAL_WITHHOLD_BODY
 *   body_equals_failure_envelope  ← body byte-equals FAILURE_ENVELOPE_FINAL_ANSWER
 *   source_answer_type           ← /api/public/status .sourceAnswerType / .finalPublicAnswerSource (when present)
 *   suppressed_candidates_count  ← /api/public/status .suppressedCandidatesCount
 *                                  (Task #1178 — redacted COUNT only, no
 *                                  bodies, no token list, admin-allowlisted
 *                                  on the public serializer)
 *
 * Any field that the harness could not retrieve is recorded as `null`.
 */
export interface PipelineStructuralFields {
  publication_state: "certified" | "advisory" | "withheld" | "failed" | string | null;
  publication_reason_code: string | null;
  withhold_reason_code: string | null;
  withhold_reason_detail: string | null;
  withheld_causes: string[] | null;
  advisory_causes: string[] | null;
  chosen_source: "synth" | "baseline" | "recovery" | "none" | string | null;
  candidate_count: number | null;
  /**
   * Derived boolean: `candidate_count > 0`. Captured separately so the
   * structural comparator can flag a 1→0 (or 0→1) transition as a
   * locked-semantic regression even when the raw count drift would
   * otherwise look like ordinary numeric movement. Null when the raw
   * candidate_count is null.
   */
  candidate_count_positive: boolean | null;
  confidence_tier: "none" | "low" | "medium" | "high" | string | null;
  /**
   * Confidence posture surfaced via `publicResponse.confidencePosture`.
   * Ceiling vocabulary defined in `shared/canonical-types.ts`
   * (`ConfidencePosture`). Compared strictly by the structural comparator;
   * a posture flip is a locked structural regression.
   */
  posture: "not_enough_signal" | "useful_but_conditional" | "strongly_supported" | string | null;
  fallback_used: boolean | null;
  body_length: number | null;
  body_equals_withhold_envelope: boolean | null;
  body_equals_failure_envelope: boolean | null;
  source_answer_type: string | null;
  suppressed_candidates_count: number | null;
  /**
   * Boolean view of `metadata.suppressedCandidates` presence on the
   * server side. The bench cannot fetch the array publicly (admin-only),
   * but downstream task #1178 may add a redacted boolean to the public
   * surface. Recorded as null in standard captures today; the structural
   * comparator emits an info diff if presence flips between baseline and
   * candidate when both sides observed it.
   */
  suppressed_candidates_present: boolean | null;
}

/**
 * Task #1171 — recorded I1–I8 violation. Mirrors the runtime assertion
 * shape (`PipelineInvariantViolation` in
 * `server/lib/runtime/output/assert-pipeline-invariants.ts`) but uses
 * bench-side I-codes so reviewers can tell at a glance whether the
 * violation was caught at runtime (A1–A5) or at bench-capture (I1–I8).
 */
export interface PipelineInvariantViolationRecord {
  code: BenchPipelineInvariantCode;
  severity: "violation" | "info";
  detail: string;
  fields: Record<string, unknown>;
}

export type BenchPipelineInvariantCode =
  | "I1_PUBLICATION_STATE_INVALID"
  | "I2_PUBLICATION_REASON_CODE_MISSING"
  | "I3_WITHHELD_CAUSES_EMPTY"
  | "I4_BODY_STATE_INCONSISTENT"
  | "I5_CHOSEN_SOURCE_MISSING_OR_INVALID"
  | "I6_CANDIDATE_COUNT_INVALID"
  | "I7_CONFIDENCE_TIER_INVALID"
  | "I8_SOURCE_ANSWER_TYPE_INCOHERENT"
  | "I9_SUPPRESSED_CANDIDATES_INVALID"
  | "I1_NOT_OBSERVABLE"
  | "I2_NOT_OBSERVABLE"
  | "I3_NOT_OBSERVABLE"
  | "I4_NOT_OBSERVABLE"
  | "I5_NOT_OBSERVABLE"
  | "I6_NOT_OBSERVABLE"
  | "I7_NOT_OBSERVABLE"
  | "I8_NOT_OBSERVABLE"
  | "I9_NOT_OBSERVABLE";

export interface AggregateReport {
  schema_version: string;
  fixtures_version: string;
  git_sha: string;
  captured_at_iso: string;
  per_tier: Record<ComplexityTier, {
    total_duration_ms_p50: number;
    total_duration_ms_worst: number;
    sample_count: number;
  }>;
  totals: {
    retry_count: number;
    timeout_count: number;
    continuation_count: number;
  };
  per_phase_attribution_ms: Record<string, number>;
  kill_switches_active: Record<string, string>;
  capture_status: "captured" | "scaffold_pending_regeneration";
}
