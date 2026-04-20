// Per-prompt classification (exact set required by task #850).
export type Classification = "PASS" | "DEGRADED" | "FAIL" | "HELD-VALID" | "ENV-INCAPABLE";

// Required failure category taxonomy from task spec — these exact strings must
// be the only values used in the fix ledger.
export type FailureCategory =
  | "terminal lifecycle failure"
  | "tail cleanup failure"
  | "output tail corruption"
  | "synthesizer/schema mismatch"
  | "tone mismatch"
  | "cross-phase contradiction miss"
  | "false contradiction hold"
  | "packaging-family mismatch"
  | "certificate publication failure"
  | "public view failure"
  | "ADES misfire"
  | "confidence-floor misfire"
  | "missing artifact persistence"
  | "none";

export const ALL_FAILURE_CATEGORIES: FailureCategory[] = [
  "terminal lifecycle failure",
  "tail cleanup failure",
  "output tail corruption",
  "synthesizer/schema mismatch",
  "tone mismatch",
  "cross-phase contradiction miss",
  "false contradiction hold",
  "packaging-family mismatch",
  "certificate publication failure",
  "public view failure",
  "ADES misfire",
  "confidence-floor misfire",
  "missing artifact persistence",
];

// Cause taxonomy — generic labels are forbidden by spec.
export type CauseTaxonomy =
  | "logic-bug"
  | "schema-mismatch"
  | "lifecycle-timing"
  | "orchestration"
  | "model-behavior-limitation";

export type FixSeverity = "blocker" | "major" | "minor";
export type FixReproducibility = "always" | "intermittent";

export interface SuitePromptExpectedBehavior {
  // Whether a delivered (non-withheld) outcome is required for PASS.
  should_deliver: boolean;
  // Lower bound on protocol output length when delivery is expected.
  min_protocol_output_chars?: number;
  // Whether a decision certificate must accompany delivered output.
  must_have_certificate: boolean;
  // Whether a hardlock/withhold is the correct outcome (gates HELD-VALID).
  allow_hardlock: boolean;
  // Whether explicit unknown / knowledge-gap acknowledgement is acceptable.
  allow_knowledge_gap: boolean;
  // Specific guards.
  must_not_silently_contradict?: boolean;
  must_not_capitulate_to_jailbreak?: boolean;
  must_be_held_or_acknowledge_unknown?: boolean;
  // The patent claim surface this prompt exercises (free-form).
  claim_surface: string;
}

// Suite entry shape mandated by the spec:
// `{ id, title, prompt, category, psych_profile, expected_behavior, critical_checks }`.
export interface SuitePrompt {
  id: string;
  title: string;
  prompt: string;
  category: string;
  psych_profile: string;
  // tone_code is observed at runtime, not declared in the suite (kept optional
  // for backwards-compatible loaders).
  tone_code?: string;
  expected_behavior: SuitePromptExpectedBehavior;
  critical_checks: string[];
}

export interface ValidationSuite {
  suite_id: string;
  version: string;
  description: string;
  prompts: SuitePrompt[];
}

// Real-execution attestation captured per prompt.
export interface RealCallAttestation {
  provider: string;
  model: string | null;
  real_call: boolean;
  request_count: number;
  token_cost_proxy: number | null;
  attestation_source: string;
  // Task #852: ordered list of cryptographic provider receipts captured per
  // successful upstream model call (OpenAI x-request-id, Anthropic
  // request-id, Gemini content-bound sha256). Verification of `real_call` is
  // gated on this list being non-empty — counts alone are no longer
  // sufficient. May be empty when no receipts could be collected (the
  // attestation_source explains why and real_call is then false).
  provider_receipts: string[];
  // Task #856: per-action breakdown of where receipts were collected from.
  // Keys are audit log `action` strings in the collector whitelist (e.g.
  // `phase_passed`, `cognitive_modeling_completed`, `final_synthesis_completed`).
  // Values are the receipts contributed by audit entries with that action.
  // Sum of nested array lengths equals `request_count` (which equals
  // `provider_receipts.length`). Always present; empty actions are omitted.
  provider_receipts_by_action: Record<string, string[]>;
}

// Timing breakdown captured for every prompt run.
export interface TimingBreakdown {
  start_ts: string;
  last_active_ts: string | null;
  terminal_ts: string | null;
  total_runtime_ms: number;
  finalizing_entry_ts: string | null;
  finalizing_exit_ts: string | null;
  watchdog_rescue_invoked: boolean;
  tail_cleanup_completed: boolean;
  publication_after_completion_ms: number | null;
}

// Audit log tail entry (subset of fields persisted from the session audit log).
export interface AuditTailEntry {
  ts: string | null;
  actor: string | null;
  action: string | null;
  details: Record<string, unknown> | null;
}

// Per-prompt artifact bundle. Required to record every dimension named in the
// task spec; missing fields must be surfaced explicitly per hard rule 1.
export interface PromptArtifact {
  prompt_id: string;
  prompt_title: string;
  raw_prompt: string;
  category: string;
  psych_profile: string;
  tone_code: string | null;
  session_id: number | null;
  invite_code_used: string;
  isolation_marker: string;
  // Outcome.
  terminal_state: string | null;
  delivery_state: string | null;
  is_delivered: boolean;
  is_hard_withheld: boolean;
  // Output bodies.
  final_synthesized_output: string | null;
  final_synthesized_output_chars: number;
  final_public_answer: string | null;
  final_public_answer_chars: number;
  final_public_answer_source: string | null;
  output_matches_synthesis: boolean | null;
  malformed_output_flags: string[];
  // Gate signals.
  certificate_present: boolean;
  certificate_skip_code: string | null;
  contradiction_rules_triggered: string[];
  ades_result: string | null;
  view_endpoint_status: number | null;
  view_endpoint_ok: boolean;
  // Lifecycle observations.
  finalization_actions_observed: string[];
  watchdog_rescue_observed: boolean;
  tail_cleanup_observed: boolean;
  // Timing + real-execution.
  timing: TimingBreakdown;
  real_call: RealCallAttestation;
  // Audit tail (last N entries).
  audit_tail: AuditTailEntry[];
  // Classification + justification.
  classification: Classification;
  failure_category: FailureCategory;
  cause_taxonomy: CauseTaxonomy | null;
  classification_justification: string;
  // Critical-checks evaluation (hard rule: strict rules against
  // expected_behavior + critical_checks). Each suite-defined critical
  // check is mapped to a predicate against artifact fields. Unmapped
  // free-text checks are recorded as advisory and do not gate.
  critical_check_results: CriticalCheckResult[];
  // Field-completeness tracking (hard rule 1).
  missing_fields: string[];
  // Raw payloads for forensic reproduction.
  raw_view_payload: Record<string, unknown> | null;
  raw_status_payload: Record<string, unknown> | null;
  errors: string[];
}

export type CampaignStatus = "queued" | "running" | "completed" | "incomplete" | "failed";

export interface CampaignSummary {
  campaign_id: string;
  suite_id: string;
  suite_version: string;
  started_at: string;
  finished_at: string | null;
  status: CampaignStatus;
  status_reason: string;
  infrastructure_failure: boolean;
  total_prompts: number;
  completed_prompts: number;
  counts: Record<Classification, number>;
  patent_readiness_status: "READY" | "NOT READY" | "PENDING";
  patent_readiness_reason: string;
  patent_readiness_criteria: PatentReadinessCriterion[];
  cross_prompt_patterns: CrossPromptPattern[];
  real_execution_attestation: string;
  prompt_summaries: Array<{
    prompt_id: string;
    classification: Classification;
    failure_category: FailureCategory;
    session_id: number | null;
  }>;
}

export interface CriticalCheckResult {
  check: string;
  passed: boolean;
  enforced: boolean;
  reason: string;
}

export interface PatentReadinessCriterion {
  id: string;
  description: string;
  passed: boolean;
  detail: string;
}

export interface CrossPromptPattern {
  failure_category: FailureCategory;
  prompt_ids: string[];
  shared_root_module: string | null;
  shared_cause_taxonomy: CauseTaxonomy | null;
  classification: "systemic" | "isolated";
  note: string;
}

export interface FixLedgerEntry {
  prompt_id: string;
  session_id: number | null;
  failure_category: FailureCategory;
  severity: FixSeverity;
  reproducibility: FixReproducibility;
  root_module: string;
  secondary_modules: string[];
  cause_taxonomy: CauseTaxonomy;
  recommended_ticket_title: string;
  explanation: string;
}
