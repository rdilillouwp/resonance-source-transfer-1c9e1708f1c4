export type BenchmarkDomain =
  | "business_strategic"
  | "relationship_interpersonal"
  | "grief_loss_emotional"
  | "health_ethics_values"
  | "career_financial";

export type ModelId =
  | "resonance"
  | "gpt-5"
  | "claude-sonnet-4-5"
  | "gemini-2.5-flash"
  | "gpt-4.1"
  | "claude-3-5-sonnet";

export interface HistoricalFixtureSource {
  id: string;
  domain: BenchmarkDomain;
  prompt: string;
  evaluator_context?: string;
}

export interface ModelOutput {
  model: ModelId;
  fixture_id: string;
  collected_at_iso: string;
  output: string;
  token_usage?: { prompt: number; completion: number };
  duration_ms?: number;
  commit_hash?: string | null;
  model_version?: string | null;
  error?: string;
}

export type RubricScore = 1 | 2 | 3 | 4 | 5;

export interface RubricScores {
  usefulness: number;
  trustworthiness: number;
  specificity: number;
  emotional_intelligence: number;
  actionability: number;
  decisiveness: number;
  nuance: number;
  after_effect: number;
}

export interface RubricScoresWithTotal extends RubricScores {
  total: number;
  judge_reasoning?: string;
}
