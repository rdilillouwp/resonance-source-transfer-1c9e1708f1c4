/**
 * Task #1699 — Competitive Benchmark Suite: shared types.
 *
 * Two-track scoring:
 *   Track 1 — Automated LLM judge (consensus of two neutral models).
 *             Re-runnable. Used for regression detection after each quality task.
 *   Track 2 — Human blind scoring. Model labels stripped and randomized.
 *             Used for investor-facing comparison reports.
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
  | "gpt-4.1"
  | "claude-3-5-sonnet"
  | "gemini-2.0-flash";

export interface CompetitiveFixture {
  id: string;
  domain: Domain;
  prompt: string;
  /**
   * Optional context about what makes this prompt genuinely hard.
   * Used to brief human evaluators — not shown to models.
   */
  evaluator_context?: string;
}

export interface ResonanceDiagnostics {
  sessionId: number | null;
  /** RUN-NNNNN identifier from adaptiveIntelligence.publicProof.runId; null if proof absent */
  runId: string | null;
  routeFamily: string | null;
  publicationState: string | null;
  /**
   * The raw synthesized output produced by the protocol engine (canonical form,
   * before public-response reformatting). Sourced from public-response endpoint
   * synthesizedOutput / finalPublicAnswer fields.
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
  error?: string;
  /** RESONANCE-only: diagnostic fields captured from the session after completion */
  resonance_diagnostics?: ResonanceDiagnostics | null;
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

export interface Track1Score {
  fixture_id: string;
  model: ModelId;
  judge_model_a: string;
  judge_model_b: string;
  scores_a: RubricScoresWithTotal;
  scores_b: RubricScoresWithTotal;
  /** Consensus: average of both judges, rounded to 2dp */
  consensus: RubricScoresWithTotal;
  scored_at_iso: string;
  scoring_error?: string;
}

/** Track 2: human scoring — model labels stripped, order randomized */
export interface Track2ScoreEntry {
  /** Assigned during blinding — the evaluator only knows this label, not the model */
  blind_label: string;
  fixture_id: string;
  scores: RubricScoresWithTotal;
  evaluator_notes?: string;
  scored_at_iso?: string;
}

export interface Track2Session {
  schema_version: string;
  session_id: string;
  created_at_iso: string;
  /** SHA-256 of the blind_label→model mapping, published after scoring */
  reveal_hash: string;
  scores: Track2ScoreEntry[];
}

export interface CompetitiveReport {
  schema_version: string;
  generated_at_iso: string;
  fixture_count: number;
  model_ids: ModelId[];
  /** Per-model, per-dimension average score (Track 1) */
  track1_by_model_dimension: Record<ModelId, Record<keyof RubricScores, number>>;
  /** Per-model, per-domain average score (Track 1) */
  track1_by_model_domain: Record<ModelId, Record<Domain, number>>;
  /** Per-model overall average (Track 1) */
  track1_overall: Record<ModelId, number>;
  /** Where RESONANCE leads vs each competitor (dimension-level) */
  resonance_lead_dimensions: string[];
  resonance_trail_dimensions: string[];
  resonance_tie_dimensions: string[];
}
