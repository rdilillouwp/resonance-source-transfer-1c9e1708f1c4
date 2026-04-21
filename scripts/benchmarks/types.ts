// ═══════════════════════════════════════════════════════════════════════════
// Canonical benchmark report schema — Task #912.
//
// Frozen: any downstream task that wants to add fields must bump
// REPORT_SCHEMA_VERSION and update the diff tool. Never silently extend
// this type — downstream baselines are pinned to a specific schema_version
// and silent shape changes break the contract.
// ═══════════════════════════════════════════════════════════════════════════

export const REPORT_SCHEMA_VERSION = "1.1.0";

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
    delivery_tier: "CERTIFIED" | "PROVISIONAL" | "FAILED";
    usable_answer_exists: boolean;
    certification_passed: boolean;
  } | null;
  publication_outcome: "CERTIFIED" | "PROVISIONAL" | "FAILED" | "WITHHELD" | "UNKNOWN";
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
}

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
