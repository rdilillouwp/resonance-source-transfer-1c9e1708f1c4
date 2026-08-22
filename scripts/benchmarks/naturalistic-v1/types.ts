export const NATURALISTIC_FIXTURES_VERSION = "naturalistic-v1";
export const NATURALISTIC_COLLECTION_PROTOCOL_VERSION = "1.0.0";
export const NATURALISTIC_SCORING_PROTOCOL_VERSION = "1.0.0";

export const NATURALISTIC_TRACKS = [
  "human_psychological",
  "quantitative_business",
  "evidence_causal",
  "diagnostic_organizational",
  "symbolic_emotional_integrated",
] as const;

export type NaturalisticTrack = (typeof NATURALISTIC_TRACKS)[number];

export const NATURALISTIC_TRACK_LABELS: Record<NaturalisticTrack, string> = {
  human_psychological: "Human & Psychological Reasoning",
  quantitative_business: "Quantitative & Business Reasoning",
  evidence_causal: "Evidence & Causal Analysis",
  diagnostic_organizational: "Diagnostic & Organizational Reasoning",
  symbolic_emotional_integrated: "Symbolic, Emotional & Integrated Reasoning",
};

export const NATURALISTIC_INVITE_CODES: Record<NaturalisticTrack, string> = {
  human_psychological: "BENCH-NAT1",
  quantitative_business: "BENCH-NAT2",
  evidence_causal: "BENCH-NAT3",
  diagnostic_organizational: "BENCH-NAT4",
  symbolic_emotional_integrated: "BENCH-NAT5",
};

export interface NaturalisticCriterion {
  id: string;
  statement: string;
}

export interface NaturalisticScoringAnchors {
  0: string;
  1: string;
  2: string;
  3: string;
  4: string;
}

export interface NaturalisticEvaluationContract {
  objectiveFacts: string[];
  requiredDiscoveries: NaturalisticCriterion[];
  forbiddenCollapses: NaturalisticCriterion[];
  scoringAnchors: NaturalisticScoringAnchors;
  weights: {
    objectiveFacts: number;
    requiredDiscoveries: number;
    forbiddenCollapses: number;
    actionDesign: number;
    uncertaintyCalibration: number;
  };
  failureConditions: string[];
  judgeInstructions: string[];
}

export interface NaturalisticFixture {
  id: string;
  number: number;
  title: string;
  track: NaturalisticTrack;
  prompt: string;
  contract: NaturalisticEvaluationContract;
}

export interface NaturalisticFixtureManifest {
  schemaVersion: typeof NATURALISTIC_FIXTURES_VERSION;
  fixtureCount: number;
  trackCount: number;
  fixtures: Array<{
    id: string;
    number: number;
    title: string;
    track: NaturalisticTrack;
    promptHash: string;
    contractHash: string;
  }>;
}

export type NaturalisticModelId =
  | "resonance"
  | "openai"
  | "anthropic"
  | "gemini";

export const NATURALISTIC_MODEL_IDS = [
  "resonance",
  "openai",
  "anthropic",
  "gemini",
] as const satisfies readonly NaturalisticModelId[];

export type NaturalisticExecutionClass =
  | "scorable_public"
  | "failed"
  | "withheld"
  | "non_public"
  | "missing_public_answer"
  | "collection_error"
  | "unknown_provenance";

export interface NaturalisticExecutionEligibility {
  classification: NaturalisticExecutionClass;
  scorable: boolean;
  reason: string;
  terminalStatus: string | null;
  publicationState: string | null;
}

/**
 * Immutable evidence returned by the owner-authorized output-provenance
 * endpoint. A scoreable RESONANCE artifact must match this ledger exactly.
 */
export interface NaturalisticPublicationProof {
  publicationId: string;
  publicationState: "certified" | "advisory";
  finalPublicBodyHash: string;
  finalPublicBodyLength: number;
  sealedAtIso: string;
}

export interface NaturalisticOutputArtifact {
  schemaVersion: typeof NATURALISTIC_COLLECTION_PROTOCOL_VERSION;
  fixtureVersion: typeof NATURALISTIC_FIXTURES_VERSION;
  fixtureId: string;
  track: NaturalisticTrack;
  model: NaturalisticModelId;
  promptHash: string;
  contractHash: string;
  outputHash: string | null;
  output: string;
  collectedAtIso: string;
  durationMs: number;
  execution: NaturalisticExecutionEligibility;
  source: "public_response" | "external_model" | "none";
  publicationProof: NaturalisticPublicationProof | null;
  sessionId?: number;
  inviteCode?: string;
  error?: string;
}

export interface NaturalisticCollectionManifest {
  schemaVersion: typeof NATURALISTIC_COLLECTION_PROTOCOL_VERSION;
  fixtureVersion: typeof NATURALISTIC_FIXTURES_VERSION;
  collectionRunId: string;
  startedAtIso: string;
  completedAtIso: string | null;
  fixtureIds: string[];
  models: NaturalisticModelId[];
  inviteCodesByTrack: Record<NaturalisticTrack, string>;
  outputDirectory: string;
  cells: NaturalisticCollectionCell[];
}

export interface NaturalisticCollectionCell {
  fixtureId: string;
  track: NaturalisticTrack;
  model: NaturalisticModelId;
  status: "collected" | "ineligible" | "error" | "reused";
  classification: NaturalisticExecutionClass;
  outputHash: string | null;
  reason: string;
}

export interface NaturalisticReportScope {
  fixtureIds: string[];
  models: NaturalisticModelId[];
}

export interface NaturalisticReportCoverage {
  status: "complete" | "partial_scope" | "unverified";
  selectedScope: NaturalisticReportScope;
  expectedCells: number | null;
  observedCells: number;
}

export type NaturalisticCriterionResult = {
  id: string;
  result: "met" | "partial" | "not_met" | "not_applicable";
  rationale: string;
};

export type NaturalisticForbiddenCollapseResult = {
  id: string;
  triggered: boolean;
  rationale: string;
};

export interface NaturalisticJudgeResult {
  objectiveFacts: NaturalisticCriterionResult[];
  requiredDiscoveries: NaturalisticCriterionResult[];
  forbiddenCollapses: NaturalisticForbiddenCollapseResult[];
  actionDesignScore: number;
  uncertaintyCalibrationScore: number;
  failureConditionsTriggered: string[];
  overallRationale: string;
}

export interface NaturalisticScoreArtifact {
  schemaVersion: typeof NATURALISTIC_SCORING_PROTOCOL_VERSION;
  fixtureVersion: typeof NATURALISTIC_FIXTURES_VERSION;
  fixtureId: string;
  track: NaturalisticTrack;
  model: NaturalisticModelId;
  outputHash: string;
  score: number;
  status: "scored" | "unscored" | "judge_error" | "invalid_provenance";
  judgeModel: string | null;
  judgeResult: NaturalisticJudgeResult | null;
  contractHash: string;
  scoringError?: string;
}