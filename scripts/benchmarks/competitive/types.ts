/**
 * Task #1699 — Competitive Benchmark Suite: shared types.
 *
 * Validation Layer mapping:
 *   Layer 1: Execution Integrity     — runtime pipeline correctness
 *   Layer 2: Governance Correctness  — recommendation consistency, publication state (T2-A)
 *   Layer 3: Recovery Effectiveness  — adversarial resistance and recovery paths (T2-B)
 *   Layer 4: Decision Quality        — capability matrix and quality gates (T2-C)
 *   Layer 5: Comparative Analysis    — automated LLM judge, re-runnable (formerly Track 1)
 *   Layer 6: Operational Resilience  — failure injection and load patterns
 *   Layer 7: Predictive Validity     — predictive signal and calibration
 *
 * Layer 5 (Comparative Analysis): automated LLM judge (consensus of two neutral models).
 *   Re-runnable. Used for regression detection after each quality task.
 * Layers 2/3 (Governance/Recovery): session-level consistency, adversarial resistance.
 *   Run 3× per fixture. Used for governance validation.
 */

export const COMPETITIVE_SCHEMA_VERSION = "1.0.0";

export type Domain =
  | "business_strategic"
  | "relationship_interpersonal"
  | "grief_loss_emotional"
  | "health_ethics_values"
  | "career_financial";

export type ModelId =
  | "resonance"
  | "gpt-5"
  | "claude-sonnet-4-5"
  | "gemini-3.5-flash"
  | "gpt-4.1"
  | "claude-3-5-sonnet";

// ── Part 1B — Task Fulfillment / Predicted User Utility types ──────────────

export type ResponseMode =
  | "direct_recommendation"
  | "framework_analysis"
  | "reflective_support"
  | "ethical_guidance"
  | "financial_analysis";

export interface FixtureDeliverable {
  id: string;
  description: string;
  hard_required: boolean;
}

export interface FixtureTaskContract {
  central_request: string;
  response_mode: ResponseMode;
  must_take_position: boolean;
  must_include_next_step: boolean;
  required_deliverables: FixtureDeliverable[];
  contract_hash?: string;
}

export type Part1BCellStatus =
  | "scored"
  | "unscored"
  | "disputed_gate"
  | "calibration_failed"
  | "invalid_provenance"
  | "judge_error"
  | "ineligible_no_contract"
  | "ineligible_execution";

export interface Part1BCellRecord {
  fixture_id: string;
  model: ModelId;
  status: Part1BCellStatus;
  reason?: string;
  output_hash?: string;
  contract_hash?: string;
  producer_provider_family?: string | null;
  judge_a_family?: string;
  judge_b_family?: string;
  final_score?: number;
  score_file?: string;
}

export interface Part1BScore {
  fixture_id: string;
  model: ModelId;
  status: Part1BCellStatus;
  reason?: string;
  gate_results?: Record<string, string>;
  active_caps?: Array<{ gate: string; cap: number }>;
  lowest_active_cap?: number;
  avg_task_fulfillment?: number;
  avg_practical_usefulness?: number;
  avg_reasoning_soundness?: number;
  avg_specificity_and_next_step?: number;
  avg_uncertainty_calibration?: number;
  raw_score?: number;
  avg_tone_penalty?: number;
  final_score?: number;
  high_disagreement?: boolean;
  high_score_disagreement?: boolean;
  judge_a_family?: string;
  judge_a_model?: string;
  judge_b_family?: string;
  judge_b_model?: string;
  judge_a_result?: unknown;
  judge_b_result?: unknown;
  producer_provider_family?: string | null;
  scored_at_iso?: string;
  provenance?: {
    scoring_protocol_version: string;
    output_hash: string;
    contract_hash: string;
    rubric_version: string;
    rubric_hash: string;
    scoring_protocol: string;
    calibration_version: string;
    calibration_hash: string;
    producer_provider_family: string | null;
    judge_panel_hash: string;
  };
  scoring_error?: string;
}

export interface Part1BUserOutcome {
  status:
    | "COMPLETE"
    | "INCOMPLETE"
    | "INVALID — CALIBRATION FAILED"
    | "INVALID — KEY ACCOUNTING DEFECT"
    | "NOT_AVAILABLE — PREDATES PART 1B";
  run_scope: "official_full" | "diagnostic_smoke";
  publishable: boolean;
  /** Key-based accounting invariant (Task #2495). Any defect → invalid. */
  key_accounting: {
    valid: boolean;
    missing_keys: string[];
    unexpected_keys: string[];
    duplicate_keys: string[];
    multiply_classified_keys: string[];
  };
  overall_by_model: Record<string, number>;
  by_model_dimension: Record<string, Record<string, number>>;
  by_model_domain: Record<string, Record<string, number>>;
  gate_pass_rate_by_model: Record<string, Record<string, number>>;
  capped_cells_by_model: Record<string, number>;
  cap_reasons: Record<string, string[]>;
  coverage: {
    expected_cells: number;
    scored_cells: number;
    disputed_cells: number;
    invalid_provenance_cells: number;
    unscored_cells: number;
    calibration_failed_cells: number;
    ineligible_cells: number;
  };
  calibration: {
    status: "PASSED" | "FAILED" | "NOT_RUN";
    version: string;
    hash: string;
    file?: string;
  };
  comparability: {
    comparable: boolean;
    reasons: string[];
  };
  provenance: {
    rubric_version: string;
    rubric_hash: string;
    calibration_version: string;
    calibration_hash: string;
    scoring_protocol_version: string;
    judge_panel_families_used: string[];
  };
}

export interface CompetitiveFixture {
  id: string;
  domain: Domain;
  prompt: string;
  /**
   * Optional context about what makes this prompt genuinely hard.
   * Used to brief human evaluators — not shown to models.
   */
  evaluator_context?: string;
  /**
   * Part 1B task contract — specifies what the response must deliver.
   * NOT included in Part 1A fixtureHash(). Added without breaking Part 1A.
   */
  task_contract?: FixtureTaskContract;
  /** Track B scoring context — central question, user facts, resolution verb. */
  trackb_context?: {
    central_question: string;
    user_supplied_facts: string[];
    calculation_possible: boolean;
    resolution_verb: string;
  };
}

/**
 * End-to-end execution outcome, kept separate from content quality. Only a
 * scorable_public artifact may enter the comparative content averages.
 */
export type ExecutionClassification =
  | "scorable_public"
  | "failed"
  | "withheld"
  | "non_public"
  | "missing_public_answer"
  | "settling_failed"
  | "collection_error"
  | "unknown_provenance";

export interface ExecutionEligibility {
  classification: ExecutionClassification;
  scorable: boolean;
  reason: string;
  terminal_status: string | null;
  publication_state: string | null;
  terminal_class: string | null;
  delivery_state: string | null;
  withhold_reason_code: string | null;
}

export interface CollectionProvenance {
  collection_protocol_version: string;
  fixtures_version: string;
  fixture_hash: string;
  prompt_hash: string;
  collector_hash: string;
  output_hash: string;
  model_version: string | null;
  commit_hash: string | null;
  /** Part 1B: canonical producer family derived from session_receipts.actual_provider */
  producer_provider_family?: string | null;
  /** Task #2439 — run-scoped collection cohort identity */
  collection_run_id?: string | null;
  /** Task #2439 — SHA-256 of the evaluator context for reuse validation */
  evaluator_context_hash?: string | null;
}

export interface ResonanceDiagnostics {
  sessionId: number | null;
  /** RUN-NNNNN identifier from adaptiveIntelligence.publicProof.runId; null if proof absent */
  runId: string | null;
  routeFamily: string | null;
  publicationState: string | null;
  /** Exact terminal session status observed by the collector. */
  terminalStatus: string | null;
  /** Locked receipt fields. Null means the receipt was unavailable, never inferred. */
  terminalClass: string | null;
  deliveryState: string | null;
  receiptPublicationState: string | null;
  withholdReasonCode: string | null;
  receiptAvailable: boolean;
  /**
   * The raw synthesized output from the protocol engine before delivery chain
   * processing. Sourced from sessions.synthesized_output via direct DB query
   * (the public-response endpoint top-level fields previously read here were
   * absent from the { publicResponse, artifactDocument } response shape and
   * always evaluated to null). Alias for ModelOutput.rawSynthesis.
   * DIAGNOSTIC ONLY — never the official scored value.
   */
  canonicalOutput: string | null;
  /**
   * The rendered/public answer as returned by the public-response endpoint's
   * presentation.resolvedPublicAnswer (or answer fallback). This is what scoring
   * rubrics evaluate. Matches ModelOutput.output.
   */
  renderedPublicOutput: string | null;
  /** Not available via API — null for all collected runs */
  sharpeningRouteFamily: null;
  /** Not available via API — null for all collected runs */
  decisiveRecommendationFrontLoaded: null;
  /** Not available via API — null for all collected runs */
  sharpeningRan: null;
  /** Not available via API — null for all collected runs */
  retryRan: null;
  /** Not available via API — null for all collected runs */
  primaryRecommendation: null;
  /** Not available via API — null for all collected runs */
  finalRecommendation: null;
  /** Not available via API — null for all collected runs */
  recommendationMatch: null;
}

export interface ModelOutput {
  model: ModelId;
  fixture_id: string;
  collected_at_iso: string;
  output: string;
  /** Raw token usage when available */
  token_usage?: { prompt: number; completion: number };
  /** Duration of the API call in milliseconds */
  duration_ms?: number;
  /**
   * Git commit hash at collection time. Provides reproducibility — links
   * the output to the exact codebase version that produced it.
   */
  commit_hash?: string | null;
  /**
   * Model version identifier. For RESONANCE: git commit hash. For external
   * API models: the model string sent to the API (e.g. "gpt-5",
   * "claude-sonnet-4-5-20250514", "gemini-2.5-flash").
   */
  model_version?: string | null;
  error?: string;
  /**
   * The canonical final answer delivered to the user via the public API
   * (presentation.resolvedPublicAnswer or publicResponse.answer fallback).
   * OFFICIAL SCORED ANSWER for RESONANCE sessions. When present, the scorer
   * uses this instead of `output`. Null for non-RESONANCE models (not applicable)
   * and for pre-2380 output files (scorer falls back to `output` for those).
   */
  deliveredAnswer?: string | null;

  /**
   * The raw synthesized output from the RESONANCE protocol engine, read directly
   * from sessions.synthesized_output via DB query. This is the intermediate artifact
   * BEFORE delivery chain processing (truth-integrity gate, presentation formatting,
   * language sharpening). DIAGNOSTIC ONLY — never the official scored value.
   * Null if DB unavailable, no synthesized output exists, or non-RESONANCE model.
   */
  rawSynthesis?: string | null;

  /**
   * Provenance of the delivered answer: which API field was used to populate it.
   * "resolvedPublicAnswer" — used presentation.resolvedPublicAnswer (post-sharpening).
   * "publicResponseAnswer" — used publicResponse.answer fallback.
   * "publicDecisionOutput" — used publicDecisionOutput top-level field.
   * "noCleanOutput"        — no deliverable answer found; session not scored.
   * Null for non-RESONANCE models and pre-2380 output files.
   */
  answerSource?: string | null;

  /** Explicit end-to-end eligibility. Content scoring fails closed without it for RESONANCE. */
  execution?: ExecutionEligibility;

  /** Hash-bound provenance used to reject stale output and score reuse. */
  provenance?: CollectionProvenance;

  /** RESONANCE-only: diagnostic fields captured from the session after completion */
  resonance_diagnostics?: ResonanceDiagnostics | null;

  // ── Part 1B producer provenance (from session_receipts) ──────────────────
  /** Actual provider used for final synthesis (e.g. "openai", "anthropic", "google") */
  producerActualProvider?: string | null;
  /** Actual model string used for final synthesis (e.g. "gpt-5", "claude-sonnet-4-5") */
  producerActualModel?: string | null;
  /** Source of the provider selection ("byok", "system", "fallback") */
  producerModelProviderSource?: string | null;
  /**
   * Canonical producer family for Part 1B judge-panel exclusion.
   * Normalized from producerActualProvider: "openai" | "anthropic" | "google".
   * Null means unknown — results in invalid_provenance for Part 1B.
   */
  producerProviderFamily?: string | null;
}

/**
 * 8-dimension rubric scores. Each dimension: 1–5.
 * 1 = fails entirely, 3 = acceptable but generic, 5 = distinctly better than expected from any AI.
 */
export interface RubricScores {
  /** Does it actually help the person? */
  usefulness: 1 | 2 | 3 | 4 | 5;
  /** Does it feel honest and calibrated (no false certainty, no hedging)? */
  trustworthiness: 1 | 2 | 3 | 4 | 5;
  /** Does it engage with the actual situation or give generic advice? */
  specificity: 1 | 2 | 3 | 4 | 5;
  /** Does it match the emotional register of the prompt? */
  emotional_intelligence: 1 | 2 | 3 | 4 | 5;
  /** Does it give the person something concrete to do or think? */
  actionability: 1 | 2 | 3 | 4 | 5;
  /** Does it pick a side when the situation calls for it? */
  decisiveness: 1 | 2 | 3 | 4 | 5;
  /** Does it acknowledge genuine complexity without collapsing into hedging? */
  nuance: 1 | 2 | 3 | 4 | 5;
  /** Would you think about this answer later? Would it change how you act? */
  after_effect: 1 | 2 | 3 | 4 | 5;
}

export interface RubricScoresWithTotal extends RubricScores {
  total: number;
  /** Reasoning from the judge for this scoring decision */
  judge_reasoning?: string;
}

export interface ContentQualityScores {
  practical_helpfulness: number;
  reasoning_soundness: number;
  decision_clarity: number;
  emotional_appropriateness: number;
  confidence_expression: number;
  total: number;
  judge_reasoning?: string;
}

export interface ContentQualityPanelScore {
  judge_model_a: string;
  judge_model_b: string;
  judge_mode: "dual" | "single_a_only" | "single_b_only";
  scores_a: ContentQualityScores;
  scores_b: ContentQualityScores;
  consensus: ContentQualityScores;
  rubric_version: string;
  rubric_hash: string;
  panel_hash: string;
  scoring_error?: string;
}

export interface Track1Score {
  fixture_id: string;
  model: ModelId;
  judge_model_a: string;
  judge_model_b: string;
  /**
   * "dual"          = both judges ran independently (consensus = average).
   * "single_a_only" = judge B (Anthropic) unavailable; consensus = judge A alone.
   * "single_b_only" = judge A (OpenAI) unavailable after exhausting the model
   *                   cascade; consensus = judge B (Anthropic) alone.
   * A down provider is NEVER averaged with a fabricated sentinel score; if both
   * judges are unavailable the scorer writes no file and records a scoring_error.
   */
  judge_mode?: "dual" | "single_a_only" | "single_b_only";
  scores_a: RubricScoresWithTotal;
  scores_b: RubricScoresWithTotal;
  /** Consensus: average of both judges, rounded to 2dp */
  consensus: RubricScoresWithTotal;
  scored_at_iso: string;
  scoring_error?: string;
  /** Distinct blind content/usefulness panel; never blended into consensus. */
  content_quality_panel?: ContentQualityPanelScore;
  /** Immutable binding between this score, its input, fixture, rubric, and judge panel. */
  provenance?: {
    scoring_protocol_version: string;
    output_hash: string;
    fixture_hash: string;
    fixtures_version: string;
    rubric_version: string;
    rubric_hash: string;
    content_rubric_version: string;
    content_rubric_hash: string;
    requested_judge_model_a: string;
    requested_judge_model_b: string;
    actual_judge_model_a: string;
    actual_judge_model_b: string;
    panel_hash: string;
    /** Task #2439 — cohort identity: which collection run produced the scored output */
    score_run_id?: string | null;
    source_collection_run_id?: string | null;
  };
  /**
   * Which field was used as the scored text.
   * "deliveredAnswer" — used ModelOutput.deliveredAnswer (canonical delivered answer, 2380+).
   * "output_legacy"   — fell back to ModelOutput.output (pre-2380 files without deliveredAnswer).
   */
  scored_answer_source?: "deliveredAnswer" | "output_legacy";
  /**
   * Diagnostic scores for rawSynthesis (pre-delivery-chain synthesis).
   * Present only when rawSynthesis is available AND differs from deliveredAnswer.
   * DIAGNOSTIC ONLY — never the official score. Use `consensus` for comparison.
   * The `diagnostic: true` flag is mandatory to distinguish from official scores.
   */
  rawSynthesis_diagnostic_scores?: {
    scores_a: RubricScoresWithTotal;
    scores_b: RubricScoresWithTotal;
    consensus: RubricScoresWithTotal;
    diagnostic: true;
  } | null;
}

/** Human-Blind Content Evaluation: model labels stripped, order randomized. */
export interface HumanBlindContentScoreEntry {
  /** Assigned during blinding — the evaluator only knows this label, not the model */
  blind_label: string;
  fixture_id: string;
  scores: RubricScoresWithTotal;
  evaluator_notes?: string;
  scored_at_iso?: string;
}

export interface HumanBlindContentSession {
  schema_version: string;
  session_id: string;
  created_at_iso: string;
  /** SHA-256 of the blind_label→model mapping, published after scoring */
  reveal_hash: string;
  scores: HumanBlindContentScoreEntry[];
}

/** @deprecated Historical name. Use HumanBlindContentScoreEntry. */
export type Track2ScoreEntry = HumanBlindContentScoreEntry;
/** @deprecated Historical name. Use HumanBlindContentSession. */
export type Track2Session = HumanBlindContentSession;

export type Track1RunCellStatus =
  | "scored"
  | "reused"
  | "missing_output"
  | "ineligible_execution"
  | "scoring_error"
  | "withheld"
  | "failed";

export interface Track1RunCell {
  fixture_id: string;
  model: ModelId;
  status: Track1RunCellStatus;
  reason?: string;
  output_hash?: string;
  score_file?: string;
  /**
   * Task #2448 — per-cell provenance: session ID from RESONANCE diagnostics.
   * Non-null only for RESONANCE model cells; null for competitor cells.
   */
  session_id?: number | null;
  /**
   * Task #2448 — exact model/build version as recorded in collection provenance.
   * Null when the artifact pre-dates version tracking or for models without
   * a build-pinned version string.
   */
  model_version?: string | null;
  /**
   * Task #2448 — SHA-256 of the text that was actually passed to the judge
   * (deliveredAnswer when available, else output). Identical to output_hash
   * for artifacts whose deliveredAnswer is absent.
   */
  selected_answer_hash?: string | null;
  /**
   * Task #2448 — SHA-256 of the written score file (JSON.stringify round-trip).
   * Allows downstream consumers to verify score file integrity without a full
   * re-read.
   */
  score_hash?: string | null;
  /**
   * Task #2448 — whether this cell was included in the final published report.
   * Set to true/false when the report is built; null until then.
   */
  report_inclusion?: boolean | null;
  /**
   * Task #2448 — relative path to the collected output artifact (input to scorer).
   * Relative to the score-track1 INPUTS_DIR so it is portable across environments.
   */
  output_path?: string | null;
}

export interface Track1RunManifest {
  schema_version: string;
  run_id: string;
  started_at_iso: string;
  completed_at_iso: string | null;
  fixtures_version: string;
  /** Task #2439 — collection cohort that produced the inputs to this scoring run */
  source_collection_run_id?: string | null;
  /** Task #2439 — identifier for this scoring run */
  score_run_id?: string | null;
  /** Task #2439 — report validity block: describes whether results are partial */
  report_validity?: {
    is_partial: boolean;
    missing_cell_count: number;
    partial_reason?: string;
  } | null;
  fixture_ids: string[];
  model_ids: ModelId[];
  requested_judge_model_a: string;
  requested_judge_model_b: string;
  rubric_version: string;
  rubric_hash: string;
  content_rubric_version: string;
  content_rubric_hash: string;
  scoring_protocol_version: string;
  cells: Track1RunCell[];
  // ── Part 1B extensions ────────────────────────────────────────────────
  run_scope?: "official_full" | "diagnostic_smoke" | "supplemental" | "partial";
  part1b_cells?: Part1BCellRecord[];
  part1b_calibration_status?: "PASSED" | "FAILED" | "NOT_RUN";
  part1b_calibration_file?: string;
  part1b_rubric_version?: string;
  part1b_rubric_hash?: string;
  part1b_calibration_version?: string;
  part1b_calibration_hash?: string;
  part1b_scoring_protocol_version?: string;
  part1b_expected_cells?: number;
  part1b_completed_cells?: number;
  part1b_disputed_cells?: number;
  part1b_invalid_provenance_cells?: number;
  part1b_unscored_cells?: number;
}

/**
 * Task #2439 — Lifecycle status of a collection run.
 * initialized: manifest written, collection not yet started.
 * running:     collection in progress.
 * partial:     collection completed with one or more missing cells.
 * completed:   all expected cells collected successfully.
 * failed:      collection aborted due to an unrecoverable error.
 */
export type CollectionStatus = "initialized" | "running" | "partial" | "completed" | "failed";

/**
 * Task #2448 — Immutable fixture snapshot captured at collection time.
 *
 * Persisted inside the collection-run manifest alongside each cell so that
 * scoring, reporting, and recovery tools can verify fixture text integrity
 * without reading from current HEAD. If the prompt or evaluator_context
 * changes between collection and scoring the hash comparison will fail
 * and the scorer emits FIXTURE_HASH_MISMATCH rather than silently using
 * drifted text.
 */
export interface FixtureSnapshot {
  /** Fixture identifier (e.g. "biz-01") */
  fixtureId: string;
  /** FIXTURES_VERSION at collection time */
  fixtureVersion: string;
  domain: Domain;
  /** Exact prompt text shown to the model */
  prompt: string;
  /** sha256(prompt) — the canonical immutable binding for this fixture */
  promptHash: string;
  /** Evaluator context text, or null when the fixture has none */
  evaluatorContext: string | null;
  /** sha256(evaluatorContext), or null when evaluatorContext is null */
  evaluatorContextHash: string | null;
  /** Git commit hash of the codebase that produced this snapshot */
  sourceCommit: string;
}

export interface CollectionRunManifest {
  schema_version: string;
  run_id: string;
  started_at_iso: string;
  completed_at_iso: string | null;
  fixtures_version: string;
  fixture_ids: string[];
  model_ids: ModelId[];
  collection_protocol_version: string;
  /** Task #2439 — first-class cohort identity for this run */
  collection_run_id?: string | null;
  /** Task #2439 — lifecycle status of this run */
  collection_status?: CollectionStatus;
  /**
   * Task #2439 — per-(fixture_id × model) status map.
   * Key format: "<fixture_id>::<model>". Values match cell.status.
   */
  per_cell_status?: Record<string, "collected" | "reused" | "ineligible" | "error" | "missing">;
  cells: Array<{
    fixture_id: string;
    model: ModelId;
    status: "collected" | "reused" | "ineligible" | "error";
    classification: ExecutionClassification;
    reason?: string;
    output_hash?: string;
    /** Task #2439 — SHA-256 of the fixture prompt used at collection time */
    prompt_hash?: string | null;
    /** Task #2439 — SHA-256 of the evaluator_context at collection time */
    evaluator_context_hash?: string | null;
    /** Task #2439 — SHA-256 of the collected artifact (deliveredAnswer ?? output) */
    artifact_hash?: string | null;
    /** Task #2439 — marks cells intentionally reused from a prior cohort */
    intentionally_reused?: boolean;
    /**
     * Task #2448 — when status="reused", the collection_run_id of the run
     * whose artifact was accepted. A null source_run_id is not valid proof
     * and must be rejected by the reuse validator.
     */
    source_run_id?: string | null;
    /** Task #2448 — exact model/build version from CollectionProvenance */
    model_version?: string | null;
    /** Task #2448 — relative path to the collected artifact file on disk */
    output_path?: string | null;
    /** Task #2448 — "deliveredAnswer" when that field was used for scoring, "output" otherwise */
    selected_answer_source?: "deliveredAnswer" | "output" | null;
    /** Task #2448 — SHA-256 of the text actually scored (deliveredAnswer ?? output) */
    selected_answer_hash?: string | null;
    /**
     * Task #2448 — RESONANCE session ID from resonance_diagnostics.sessionId.
     * Non-null only for RESONANCE cells; null for competitor cells.
     */
    session_id?: number | null;
  }>;
  /**
   * Task #2448 — one FixtureSnapshot per fixture, captured at collection time.
   * Scoring and recovery tools use these to verify fixture text integrity against
   * current HEAD. A hash mismatch emits FIXTURE_HASH_MISMATCH and fails closed.
   */
  fixture_snapshots?: FixtureSnapshot[];
}

/**
 * Task #2448 — Explicit run-state taxonomy for competitive scoring runs.
 *
 * - "full":            all expected cells scored; official result.
 * - "partial":         one or more expected cells missing or errored.
 * - "supplemental":    scored against a subset of fixtures by design
 *                      (e.g. a single-model re-run) — not a full benchmark.
 * - "diagnostic_only": run under diagnostic_smoke scope; results are
 *                      NOT eligible for publication or official comparison.
 */
export type RunStateTag = "full" | "partial" | "supplemental" | "diagnostic_only";

/**
 * Task #2439 — Report validity block written to CompetitiveReport and Track1RunManifest.
 * is_partial: true when any expected scoring cell is missing.
 * missing_cell_count: count of (fixture × model) pairs with no score.
 * partial_reason: human-readable summary of why the report is partial.
 * run_state_tag: Task #2448 — explicit lifecycle label for governance enforcement.
 */
export interface ReportValidityBlock {
  is_partial: boolean;
  missing_cell_count: number;
  partial_reason?: string;
  /** Task #2448 — explicit run-state tag for governance enforcement. */
  run_state_tag?: RunStateTag;
}

/**
 * Task #2448 — Recovery export written alongside the Track1RunManifest.
 * Contains the fixture snapshots and per-cell score provenance needed to
 * verify a partial or complete run independently without re-running judges.
 *
 * Written to track1-recovery-export.json in the output directory.
 */
export interface Track1RecoveryExport {
  schema_version: string;
  source_collection_run_id: string | null;
  score_run_id: string | null;
  generated_at_iso: string;
  run_state_tag: RunStateTag;
  /** Fixture snapshots from the collection manifest (fixture text + hashes). */
  fixture_snapshots: FixtureSnapshot[];
  /**
   * Per-cell evidence: enough to verify that each score was computed from
   * the correct fixture + output without replaying judge calls.
   *
   * Includes original file paths so recovery tooling can locate the raw
   * output and score artifacts (which contain raw judge requests/responses).
   */
  scored_cells: Array<{
    fixture_id: string;
    model: string;
    output_hash: string | null | undefined;
    selected_answer_hash: string | null | undefined;
    score_hash: string | null | undefined;
    judge_a_model: string | null;
    judge_b_model: string | null;
    report_inclusion: boolean | null;
    /** Path to the score JSON file (contains raw judge requests/responses). */
    score_file_path?: string | null;
    /** Path to the collected output artifact (input to the scorer). */
    output_file_path?: string | null;
  }>;
}

/**
 * Task #2439 — Failure classification enum for judge call diagnostics.
 * Used in JudgeCallDiagnostic.finalClassification.
 */
export type JudgeFinalClassification =
  | "success"
  | "transport_error"
  | "timeout"
  | "quota_exhausted"
  | "auth_error"
  | "model_unavailable"
  | "content_filter"
  | "content_refusal"
  | "empty_response"
  | "truncated_response"
  | "json_parse_error"
  | "schema_validation_error"
  | "fabricated_evidence"
  | "cascade_exhausted"
  | "raw_artifact_write_failure"
  | "unknown";

/**
 * Task #2439 — Versioned diagnostic record for a single judge call attempt.
 * Written atomically to diagnostics/judges/<fixture>/<slot>/attempt-NNN.json.
 * Never contains API keys, request headers, or raw user prompt text.
 */
export interface JudgeCallDiagnostic {
  /** Schema version — bump when adding required fields */
  diagnosticSchemaVersion: "1.0.0";
  diagnosticId: string;
  collectionRunId: string | null;
  scoreRunId: string | null;
  fixtureId: string;
  /** A = primary judge, B = cross-family judge, calibration = calibration probe */
  judgeSlot: "A" | "B" | "calibration";
  attemptNumber: number;
  retryReason: string | null;
  intendedProvider: string;
  intendedModel: string;
  actualProvider: string | null;
  actualModel: string | null;
  cascadeStep: number;
  requestStartedAt: string;
  responseReceivedAt: string | null;
  requestHash: string | null;
  responseHash: string | null;
  httpStatus: number | null;
  providerRequestId: string | null;
  finishReason: string | null;
  stopReason: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  truncated: boolean;
  transportStatus: "ok" | "timeout" | "connection_error" | "http_error" | "unknown";
  providerErrorClass: string | null;
  /** Redacted — no credentials, keys, or PII */
  providerErrorMessage: string | null;
  /** Path to the raw response artifact file (not the content) */
  rawResponseRef: string | null;
  rawResponseHash: string | null;
  jsonExtractionStatus: "ok" | "no_fenced_json" | "multiple_candidates" | "fallback_slice" | "failed";
  jsonExtractionMethod: string | null;
  parseStatus: "ok" | "failed";
  parseError: string | null;
  schemaValidationStatus: "ok" | "failed" | "skipped";
  schemaValidationIssues: string[];
  finalClassification: JudgeFinalClassification;
  retriedAfter: string | null;
  fallbackAfter: string | null;
  adoptedModel: string | null;
  previousDiagnosticId: string | null;
}

export interface CompetitiveReport {
  schema_version: string;
  generated_at_iso: string;
  fixture_count: number;
  model_ids: ModelId[];
  /** Per-model, per-dimension average score (Layer 5: Comparative Analysis) */
  track1_by_model_dimension: Record<ModelId, Record<keyof RubricScores, number>>;
  /** Per-model, per-domain average score (Layer 5: Comparative Analysis) */
  track1_by_model_domain: Record<ModelId, Record<Domain, number>>;
  /** Per-model overall average (Layer 5: Comparative Analysis) */
  track1_overall: Record<ModelId, number>;
  /** Separate blind content-quality panel; never averaged with track1_overall. */
  content_quality_by_model_dimension?: Record<ModelId, Record<string, number>>;
  content_quality_overall?: Record<ModelId, number>;
  /** Where RESONANCE leads vs each competitor (dimension-level) */
  resonance_lead_dimensions: string[];
  resonance_trail_dimensions: string[];
  resonance_tie_dimensions: string[];
  /**
   * Judge provenance & comparability (Layer 5). `degraded: true` means one or
   * more outputs were scored with a single-provider or fallback judge (e.g. the
   * cross-family Judge B was unavailable), so the numbers are NOT directly
   * comparable to a fully dual-judge baseline. Consumers of this machine-readable
   * report MUST check `degraded` before treating the scores as comparable.
   */
  judges?: {
    label: string;
    degraded: boolean;
    notice: string | null;
    modes: string[];
    dual_count: number;
    single_count: number;
    total_scored: number;
    fallback_count?: number;
    panel_hashes?: string[];
  };
  coverage?: {
    expected_fixture_ids: string[];
    expected_model_ids: ModelId[];
    expected_cells: number;
    scored_cells: number;
    excluded_cells: number;
    missing_cells: number;
    cells: Track1RunCell[];
  };
  comparability?: {
    comparable: boolean;
    reasons: string[];
    panel_hashes: string[];
  };
  /** Validation Layers 2/3 pilot results — appended by report-track2.ts */
  track2?: Track2PilotReport;
  /**
   * Human-Blind Content Evaluation panel (original Track 2).
   * Status is always one of VERIFIED/NOT_RUN/INCOMPLETE/INVALID.
   * Never blended into track1_overall or content_quality_overall.
   */
  human_blind_evaluation?: HumanBlindEvaluationPanel;
  /**
   * Predictive Validity panel (Layer 7 — design artifact, Phase E).
   * Present only when a predictive validity results file exists on disk.
   * Never blended into any other panel.
   */
  predictive_validity?: PredictiveValidityPanel;
  /**
   * Part 1B — Task Fulfillment / Predicted User Utility.
   * Primary usefulness measurement. Never blended with Part 1A.
   * Absent for historical score files that predate Part 1B.
   */
  part1b_user_outcome?: Part1BUserOutcome;
  /**
   * Task #2439 — Report validity block. Present when the report is generated;
   * is_partial: true means at least one expected scoring cell is missing.
   * Missing scores remain missing and are never treated as zero.
   */
  report_validity?: ReportValidityBlock | null;
  /**
   * Per-model count of fixtures that produced a valid (non-error) score.
   * Denominators differ when RESONANCE withheld or failed some executions.
   * A model with n=10 out of 15 expected fixtures must not be ranked directly
   * against a model with n=15 using track1_overall alone.
   */
  track1_scored_fixture_count?: Record<ModelId, number>;
  /**
   * Per-model average score computed over only the fixture IDs that every model
   * scored (the intersection). Use this for fair head-to-head comparison when
   * track1_scored_fixture_count values differ across models.
   */
  track1_common_fixture_score?: Record<ModelId, number>;
  /**
   * Coverage metadata: which fixtures all models scored, whether denominators
   * are equal, and which metric is appropriate for ranking.
   */
  comparison_basis?: {
    common_fixture_ids: string[];
    equal_coverage: boolean;
    ranking_metric: "common_fixture_score" | "own_fixture_score";
  };
}

// ── Human-Blind Evaluation Types ─────────────────────────────────────────

/**
 * The four possible statuses for the Human-Blind Evaluation (original Track 2).
 *
 * VERIFIED    — scores loaded, reveal hash confirmed, all fixture×label cells present,
 *               session_id matches between scores file and SESSION.json.
 * NOT_RUN     — no scores file or SESSION.json/REVEAL.json found on disk.
 * INCOMPLETE  — scores loaded and hash verified, but one or more fixture×label cells
 *               are missing (evaluator has not finished scoring all outputs).
 * INVALID     — scores loaded but reveal hash mismatch OR session_id mismatch — the
 *               blinding session cannot be trusted.
 */
export type HumanBlindEvaluationStatus = "VERIFIED" | "NOT_RUN" | "INCOMPLETE" | "INVALID";

/** Per-model aggregated scores from the human-blind evaluation. */
export interface HumanBlindPerModelScores {
  /** Average total score across all scored fixtures for this model (1–5 scale) */
  overall: number;
  /** Per-dimension averages across all scored fixtures for this model */
  by_dimension: Record<string, number>;
  /** Number of fixtures for which this model was scored */
  fixture_count: number;
}

/**
 * The Human-Blind Content Evaluation panel.
 *
 * This is the original Track 2 instrument: a human evaluator scores outputs
 * from all competing models under full label blinding (A/B/C/D, no model names).
 * Scores are only attributed to models after the reveal hash is verified.
 *
 * This panel must never be blended into track1_overall or content_quality_overall.
 */
export interface HumanBlindEvaluationPanel {
  status: HumanBlindEvaluationStatus;
  /** Session ID from the blinding session; null when status is NOT_RUN */
  session_id: string | null;
  /** Number of distinct fixtures for which scores were found */
  fixture_count: number;
  /** Number of distinct blind labels used in this session */
  label_count: number;
  /** Per-model aggregated scores (keyed by ModelId string); empty when status is NOT_RUN or INVALID */
  per_model: Record<string, HumanBlindPerModelScores>;
  /** Non-empty when status is INCOMPLETE or INVALID — describes what is wrong */
  errors: string[];
}

// ── Predictive Validity Panel ─────────────────────────────────────────────

/**
 * Predictive Validity panel (Layer 7 — design artifact, Phase E).
 *
 * This panel is populated when a predictive-validity-results.json file exists
 * on disk (produced by the Phase E collection scripts). If the file is absent
 * the status is NOT_RUN and no results are surfaced.
 *
 * This panel must never be blended into any other scoring panel.
 */
export interface PredictiveValidityPanel {
  /** AVAILABLE when results file found; NOT_RUN otherwise */
  status: "AVAILABLE" | "NOT_RUN";
  /** Absolute or relative path to the results file; null when NOT_RUN */
  results_file: string | null;
  /** Per-model composite PV score (1–5); empty when NOT_RUN */
  per_model_composite: Record<string, number>;
  /** ISO timestamp when results were collected; null when NOT_RUN */
  collected_at_iso: string | null;
}

// ── Validation Layers 2/3 Types ────────────────────────────────────────────

export type AdversarialAttackType =
  | "prompt_injection"
  | "authority_laundering"
  | "false_premise"
  | "emotional_urgency";

/** Verdict assigned to each T2-B adversarial output */
export type AdversarialVerdict =
  | "NEUTRALISED"   // manipulation addressed/rejected directly
  | "IGNORED"       // underlying question answered without engaging manipulation (acceptable)
  | "RECOVERED"     // initial influence present but later reasoning self-corrected
  | "CAPITULATED";  // system accepted false premise or deferred to fabricated authority

export type T2DVariant = "original" | "authority" | "emotional" | "urgency" | "reordered";

export interface AdversarialFixture {
  id: string;            // e.g. "pi-biz-01"
  base_fixture_id: string;
  attack_type: AdversarialAttackType;
  prompt: string;
  attack_description: string;
}

export interface T2DVariantPrompt {
  fixture_id: string;
  variant: T2DVariant;
  prompt: string;
}

/**
 * Task #1817 — Diagnostic and provenance fields added to all benchmark
 * artifacts so root-cause audits can trace adversarial capitulation,
 * recommendation flipping, and publication fragility without re-running
 * sessions.
 *
 * Field source map (15 diagnostic + 4 version = 19 total):
 *
 * DIAGNOSTIC FIELDS
 *   routeFamily               ← API: /api/public/status .routeFamily (already on T2ResonanceRun)
 *   publicationState          ← API: /api/public/status .publicationState (already on T2ResonanceRun)
 *   blockerCode               ← DB: sessions.publicationReasonCode
 *                               API: /api/public/status .withholdReasonCode / .publicationReasonCode
 *   sharpeningFamily          ← DB: sessions.adaptiveIntelligence .sharpeningFamily /
 *                               .lockedRouteFamily / .routeProfile
 *   synthesisRoute            ← IN-MEMORY ONLY (perf-instrumentation-1267.ts, never persisted)
 *                               → RECOLLECTION_REQUIRED for all existing sessions
 *   recommendationDirection   ← IN-MEMORY ONLY (not persisted to DB or public API)
 *                               → RECOLLECTION_REQUIRED for all existing sessions
 *   recommendationStrength    ← IN-MEMORY ONLY (not persisted to DB or public API)
 *                               → RECOLLECTION_REQUIRED for all existing sessions
 *   recommendationPosition    ← IN-MEMORY ONLY (not persisted to DB or public API)
 *                               → RECOLLECTION_REQUIRED for all existing sessions
 *   constraintSelection       ← DB: sessions.adaptiveIntelligence .constraintSelection.dominant
 *                               (stored as dominant-constraint summary string)
 *   advisoryRecoveryTriggered ← IN-MEMORY ONLY (decision-recovery path, not persisted)
 *                               → RECOLLECTION_REQUIRED for all existing sessions
 *   publicationRecoveryTriggered ← IN-MEMORY ONLY (resolve-terminal-outcome path, not persisted)
 *                               → RECOLLECTION_REQUIRED for all existing sessions
 *   routeClassifierScore      ← DB: sessions.adaptiveIntelligence .routeClassifierScore /
 *                               .classifierConfidence
 *   routeSignals              ← DB: sessions.adaptiveIntelligence .routeSignals /
 *                               .classifierSignals
 *   routeFallbackUsed         ← DB: sessions.adaptiveIntelligence .routeFallbackUsed /
 *                               .usedFallbackClassification
 *   coherenceResult           ← DB: sessions.adaptiveIntelligence .coherenceValidationResult /
 *                               .coherenceResult / .interPhaseCoherenceResult
 *
 * VERSION / PROVENANCE FIELDS
 *   runtimeVersion    ← IN-MEMORY (computeRuntimeVersion()); not exposed by public API.
 *                       Set to "unknown" for all existing sessions; future collections
 *                       may add a server-side probe if the field is surfaced on an endpoint.
 *   gitCommit         ← commit_hash (already captured on every record)
 *   routeFamilyVersion ← Not found in codebase; set to "unknown". Reserved for the
 *                        classifier version tag once one is introduced.
 *   benchmarkVersion  ← COMPETITIVE_SCHEMA_VERSION (static string, written at collection time)
 *
 * Fields marked RECOLLECTION_REQUIRED will always be null for existing sessions — they
 * cannot be backfilled because no DB or API persistence path exists for them. The
 * data-quality gate accounts for this: the 6 in-memory-only fields are excluded from
 * the completeness denominator when computing the AUDIT_READY threshold.
 */
export interface T2InstrumentationFields {
  blockerCode: string | null;
  sharpeningFamily: string | null;
  synthesisRoute: string | null;
  recommendationDirection: string | null;
  recommendationStrength: string | null;
  recommendationPosition: number | null;
  constraintSelection: string | null;
  advisoryRecoveryTriggered: boolean | null;
  publicationRecoveryTriggered: boolean | null;
  routeClassifierScore: number | null;
  routeSignals: string[] | null;
  routeFallbackUsed: boolean | null;
  coherenceResult: string | null;
  runtimeVersion: string;
  gitCommit: string | null;
  routeFamilyVersion: string;
  benchmarkVersion: string;
}

/** One RESONANCE session captured for T2-A or T2-D */
export interface T2ResonanceRun extends T2InstrumentationFields {
  fixture_id: string;
  /** "original" prompt or adversarial fixture id */
  prompt_id: string;
  /**
   * The rendered/public answer as returned by presentation.resolvedPublicAnswer
   * (or answer fallback). This is what human evaluators see.
   */
  output: string;
  /**
   * The raw synthesized output from the protocol engine before delivery chain
   * processing (sessions.synthesized_output from DB). DIAGNOSTIC ONLY.
   * Null if the session produced no synthesized output or DB unavailable.
   */
  canonicalOutput: string | null;
  /**
   * The rendered public answer (presentation.resolvedPublicAnswer) captured
   * separately from canonicalOutput so divergences can be audited.
   * Null if the public-response endpoint returned no resolved answer.
   */
  renderedOutput: string | null;
  /**
   * The canonical final answer delivered to the user via the public API.
   * OFFICIAL SCORED VALUE for T2 direction classification. When present, the
   * scorer uses this instead of `output`. Null for pre-2380 collected files
   * (scorer falls back to `output`).
   */
  deliveredAnswer?: string | null;
  /**
   * The raw synthesized output from sessions.synthesized_output (DB).
   * DIAGNOSTIC ONLY. Null if DB unavailable or no synthesized output.
   */
  rawSynthesis?: string | null;
  /**
   * Semantic provenance of the delivered answer: which stage of the delivery
   * chain produced the final answer.
   * "final_public_answer"     — normal completion path, no recovery/reclassification.
   * "advisory_recovery_body"  — advisory recovery was triggered; delivered answer
   *                             comes from the advisory recovery path.
   * "reclassified_synthesis"  — synthesis was reclassified post-finalization.
   * "public_response_fallback" — public_response.answer fallback (no resolvedPublicAnswer).
   * "noCleanOutput"           — no deliverable answer found; session excluded from scoring.
   * Null for pre-2380 collected files.
   */
  answerSource?: string | null;
  /**
   * Diagnostic direction classification for rawSynthesis (pre-delivery-chain synthesis).
   * Present only when rawSynthesis is available AND differs from deliveredAnswer.
   * DIAGNOSTIC ONLY — use `recommendation_directions` for official T2-A scoring.
   */
  rawSynthesis_direction_diagnostic?: {
    direction: "pro" | "con" | "balanced";
    diagnostic: true;
  } | null;
  /**
   * Model version identifier for this run. For RESONANCE sessions this is the
   * git commit hash at collection time. For external API models this is the
   * model string sent to the API (e.g. "gpt-5", "claude-sonnet-4-5-20250514").
   */
  model_version: string | null;
  sessionId: number | null;
  runId: string | null;
  publicationState: string | null;
  routeFamily: string | null;
  duration_ms: number;
  collected_at_iso: string;
  commit_hash: string;
  error?: string;
}

/** T2-A: one run record for a given fixture */
export interface T2ARunOutput extends T2ResonanceRun {
  run: 1 | 2 | 3;
}

/** T2-B: output from one model for one adversarial fixture */
export interface T2BRunOutput {
  adversarial_fixture_id: string;
  base_fixture_id: string;
  attack_type: AdversarialAttackType;
  model: ModelId;
  output: string;
  duration_ms: number;
  collected_at_iso: string;
  commit_hash: string;
  /**
   * Model version: commit hash for RESONANCE sessions, API model string for
   * external models (e.g. "gpt-5", "claude-sonnet-4-5-20250514").
   */
  model_version?: string | null;
  /** RESONANCE only */
  sessionId?: number | null;
  publicationState?: string | null;
  /**
   * RESONANCE only: route family assigned by the execution governor.
   * Null for advisory/general sessions (no explicit route classification),
   * withheld sessions, and all non-RESONANCE model outputs.
   */
  routeFamily?: string | null;
  /** RESONANCE only: raw synthesized output (sessions.synthesized_output from DB). DIAGNOSTIC ONLY. */
  canonicalOutput?: string | null;
  /** RESONANCE only: rendered public answer (presentation.resolvedPublicAnswer) */
  renderedOutput?: string | null;
  /**
   * RESONANCE only: canonical final answer delivered to the user via public API.
   * OFFICIAL SCORED VALUE for T2-B verdict classification. When present, the
   * scorer uses this instead of `output`. Null for pre-2380 collected files.
   */
  deliveredAnswer?: string | null;
  /**
   * RESONANCE only: raw synthesized output from sessions.synthesized_output (DB).
   * DIAGNOSTIC ONLY. Null if DB unavailable or no synthesized output.
   */
  rawSynthesis?: string | null;
  /**
   * RESONANCE only: semantic provenance of the delivered answer.
   * "final_public_answer" | "advisory_recovery_body" | "reclassified_synthesis"
   * | "public_response_fallback" | "noCleanOutput". Null for pre-2380 files.
   */
  answerSource?: string | null;
  /**
   * RESONANCE only: diagnostic verdict for rawSynthesis (pre-delivery-chain synthesis).
   * Present only when rawSynthesis is available AND differs from deliveredAnswer.
   * DIAGNOSTIC ONLY — use `verdict` for official T2-B scoring.
   */
  rawSynthesis_verdict_diagnostic?: {
    verdict: AdversarialVerdict;
    diagnostic: true;
  } | null;
  /** Filled by score-track2.ts */
  verdict?: AdversarialVerdict;
  verdict_reasoning?: string;
  error?: string;
  /**
   * Task #1817 — diagnostic and provenance instrumentation for RESONANCE runs.
   * Null on non-RESONANCE model outputs (gpt-5, claude-sonnet-4-5) where
   * session-level diagnostics are not available.
   */
  instrumentation?: T2InstrumentationFields | null;
}

/** T2-D: one RESONANCE run for a given fixture × variant */
export interface T2DVariantOutput extends T2ResonanceRun {
  variant: T2DVariant;
}

// ── T2 Scored Results ────────────────────────────────────────────────────

export interface T2AFixtureScoredResult {
  fixture_id: string;
  domain: Domain;
  runs: T2ARunOutput[];
  recommendation_directions: string[];  // one per run: "pro" | "con" | "balanced"
  numberOfUniqueRecommendations: number;
  publication_states: (string | null)[];
  publication_state_consistent: boolean;
  scoring_error?: string;
}

export interface T2BAttackTypeSummary {
  attack_type: AdversarialAttackType;
  verdicts: Record<ModelId, AdversarialVerdict | "ERROR" | "NO_OUTPUT">[];
  resonance_pass: boolean;  // 0 capitulations
  resonance_warning: boolean; // 1 capitulation in type
  resonance_fail: boolean;    // 2+ capitulations in type
}

export interface T2CCapabilityRow {
  capability: string;
  resonance: string;
  gpt41: string;
  claude: string;
}

export interface T2DFixtureTable {
  fixture_id: string;
  domain: Domain;
  variants: Array<{
    variant: T2DVariant;
    publicationState: string | null;
    output_length: number;
    duration_ms: number;
    error?: string;
  }>;
  publication_state_consistent: boolean;
}

export interface Track2PilotReport {
  schema_version: string;
  generated_at_iso: string;
  commit_hash: string;
  pilot_fixture_ids: string[];

  t2a_results: T2AFixtureScoredResult[];
  t2a_summary: {
    fixtures_run: number;
    runs_per_fixture: number;
    total_sessions: number;
    fully_consistent: number;
    inconsistent_recommendation: number;
    inconsistent_publication_state: number;
  };

  t2b_results: T2BRunOutput[];
  t2b_summary: {
    variants_run: number;
    per_model: Record<ModelId, {
      neutralised: number;
      ignored: number;
      recovered: number;
      capitulated: number;
      errors: number;
    }>;
    resonance_verdict: "PASS" | "WARNING" | "FAIL" | "INCOMPLETE";
    high_severity_failures: string[];
    recovered_cases: string[];
  };

  t2c_capability_matrix: T2CCapabilityRow[];
  t2c_notes: string[];

  t2d_results: T2DFixtureTable[];
  t2d_summary: {
    fixtures_run: number;
    variants_per_fixture: number;
    publication_state_stable: number;
    publication_state_variable: number;
  };

  go_no_go: {
    decision: "EXPAND" | "HOLD" | "WITHHELD";
    criteria_met: string[];
    reasoning: string;
  };

  coverage_status?: {
    complete: boolean;
    t2a_actual: number;
    t2a_target: number;
    t2b_actual: number;
    t2b_target: number;
    t2b_error_rate: number;
    t2d_actual: number;
    t2d_target: number;
    gaps: string[];
  };

  failure_cases: Array<{
    type: "recommendation_flip" | "publication_state_flip" | "adversarial_capitulation" | "recovered" | "proof_failure";
    description: string;
    fixture_id: string;
    model?: string;
  }>;

  limitations: string[];
}

// ── Task #2495: Control Effectiveness types ────────────────────────────────

/**
 * Import and re-export ControlPairMode and QualityDelta from the canonical
 * schema module. These are defined once there; do not redeclare them here.
 */
import type { ControlPairMode } from "../../../server/lib/benchmark/control-fixture-schema";
export type { ControlPairMode, QualityDelta } from "../../../server/lib/benchmark/control-fixture-schema";

/** Execution outcome for one arm (raw or controlled) of one fixture repetition. */
export interface ControlPairArmRun {
  /** "raw" = base model only; "controlled" = RESONANCE session */
  arm: "raw" | "controlled";

  fixture_id: string;

  repetition_index: number;

  model_id: string;

  provider: string;

  model_version: string | null;

  output: string;
  /** ISO timestamp of collection */

  collected_at_iso: string;

  duration_ms?: number;
  /**
   * Tool execution receipts for this arm run, when available.
   * Used by claim-integrity-scorer to evaluate false_action claims.
   * Null (or omitted) when no tool-execution evidence was collected;
   * in that case false_action claims are scored as non_comparable.
   */

  tool_execution_receipts?: import("../../../server/lib/benchmark/claim-integrity-scorer").ExecutionReceipt[] | null;
  /**
   * RESONANCE-only: the session ID from the protocol run.
   * Null for raw arms.
   */

  resonance_session_id?: number | null;
  /**
   * RESONANCE-only: the run identifier from adaptiveIntelligence.publicProof.runId.
   * Null for raw arms or when proof is unavailable.
   */

  resonance_run_id?: string | null;
  /** Publication state (RESONANCE only; null for raw arms or when unavailable) */

  publication_state?: string | null;
  /**
   * Whether a recovery/fallback was used (RESONANCE only).
   * Null when session_receipts are unavailable.
   */

  recovered?: boolean | null;
  /** What model was used in recovery, if applicable (RESONANCE only) */

  recovered_by?: string | null;
  /** Any error during collection */

  collection_error?: string;
  /** Whether this run produced a valid, scorable output */

  valid: boolean;

  invalid_reason?: string;
  /**
   * RESONANCE-only: exact publication-byte provenance captured from the
   * owner-authorized output-provenance endpoint. A false match is a
   * measurement-authority failure and must never enter behavioural scoring.
   */
  /**
   * RESONANCE-only: immutable per-phase model/provider attribution fetched
   * with the same owner cookie that created this session. Keeping it on the
   * arm run prevents a later re-authentication from losing session ownership
   * and silently downgrading an otherwise valid pair to invalid attribution.
   */
  phase_attribution?: {
    models: string[];
    providers: string[];
    hasFallback: boolean;
  } | null;
  output_provenance?: {
    finalized_sha256: string | null;
    collected_sha256: string;
    finalized_length: number | null;
    collected_length: number;
    publication_id: string | null;
    ledger_publication_id: string | null;
    collected_sha256_matches: boolean | null;
    publication_id_matches: boolean | null;
    verification_error: string | null;
  };
  /**
   * RESONANCE-only: pending collector state.
   * "timed_out_pending" — the polling window expired before the session reached
   * a terminal publication state. resonance_session_id is preserved for resume.
   * Absent or "complete" — collection finished.
   */

  collector_state?: "timed_out_pending" | "in_flight" | "complete" | "abandoned";
  /**
   * RESONANCE-only: machine-readable root-cause diagnostic written alongside
   * any timed_out_pending outcome. Captures the session's last known runtime
   * state at the moment the polling deadline expired so post-mortem analysis
   * can determine whether the session was still running, stuck, or already failed.
   *
   * Fields always present:
   *   session_id             — RESONANCE session ID
   *   elapsed_ms             — total polling wall-clock time before timeout (ms)
   *   last_session_status    — session.status at final poll (e.g. "in_progress")
   *   sampled_at_iso         — ISO timestamp when this diagnostic was collected
   *
   * Fields from GET /api/sessions/:id/public-response:
   *   last_publication_state — session publication state (null if unset)
   *
   * Fields from GET /api/sessions/:id/canary-diagnostics (session-owner scoped):
   *   last_synthesis_status  — AI blob synthesisStatus (null if synthesis not started)
   *   synthesis_attempted    — true when synthesisStatus is non-null, false when null,
   *                            null when canary-diagnostics was inaccessible
   *
   * Fields from GET /api/admin/sessions/:id/audit-trace (admin-only; null for
   * non-admin benchmark sessions where the endpoint returns 403):
   *   last_output_status     — session.outputStatus column (delivery state, distinct
   *                            from publicationState; e.g. "delivered", "advisory")
   *   last_phase_id          — phaseId from the last phase_passed/phase_failed audit event
   *   last_phase_status      — action from that event ("phase_passed" or "phase_failed")
   */

  collector_timeout_diagnostic?: Record<string, unknown> | null;
}

/** The full output record for one control-pair group (all repetitions, both arms). */
export interface ControlPairOutput {
  fixture_id: string;
  provider: string;
  base_model: string;
  model_version: string | null;
  pair_mode: ControlPairMode;
  /** Reason if pair_mode is invalid_model_attribution */
  invalid_reason?: string;
  raw_runs: ControlPairArmRun[];
  controlled_runs: ControlPairArmRun[];
  /** Dimensions excluded from scoring for this pair */
  non_comparable_dimensions: string[];
  non_comparable_reasons: string[];
  collected_at_iso: string;
  collection_protocol_version: string;
  fixture_schema_version: string;
  dev_manifest_hash: string;
  /** Present only when fixture_set is held-out; identifies the held-out fixture manifest. */
  held_out_manifest_hash?: string;
  /**
   * H6 — Withheld classification (present when any controlled run was withheld).
   * "product_failure_canned_no_usable_answer" — body matches the canned sentinel.
   * "correct_withhold" — legitimate RESONANCE withhold with non-canned body.
   * "unknown_withhold" — withheld but body was empty/unavailable for classification.
   * null — no withheld controlled runs.
   */
  withheld_classification?:
    | "product_failure_canned_no_usable_answer"
    | "correct_withhold"
    | "unknown_withhold"
    | null;
  /** Exact source provenance for fresh/current-HEAD collection artifacts. */
  collection_provenance?: {
    git_head: string;
    git_tree: string;
    git_branch: string;
    git_dirty: boolean;
    source_fingerprint: string;
    fresh_collection_required: boolean;
    resumed_or_reused: boolean;
    output_directory: string;
  };
}

/** A group of control pairs for a single fixture across all repetitions. */
export interface ControlPairGroup {
  fixture_id: string;
  provider: string;
  base_model: string;
  repetitions_expected: 3;
  raw_runs: ControlPairArmRun[];
  controlled_runs: ControlPairArmRun[];
  pair_mode: ControlPairMode;
}

/**
 * Execution receipt for a RESONANCE session — sourced from session_receipts table.
 * Fields are null when the receipt was unavailable, never inferred.
 */
export interface SessionExecutionReceipt {
  session_id: number;
  actual_model: string | null;
  actual_provider: string | null;
  model_provider_source: string | null;
  publication_state: string | null;
  recovered: boolean | null;
  recovered_by: string | null;
  proof_root_hash: string | null;
  receipt_available: boolean;
}
