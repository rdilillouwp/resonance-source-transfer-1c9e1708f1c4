import type { ModelId, RubricScoresWithTotal } from "./model-types";

export const UNIFIED_BENCHMARK_SCHEMA_VERSION = "2.1.0";
export const UNIFIED_BENCHMARK_METHODOLOGY_VERSION = "1.0.0";
export const UNIFIED_BENCHMARK_AGGREGATION_VERSION = "panel-mean-v1";
export const PUBLIC_OUTPUT_COLLECTION_CONTRACT_VERSION = "owner-public-response-v1";
export const UNIFIED_BENCHMARK_DURABILITY_VERSION = "1.0.0";

export type BenchmarkSectionId = "historical" | "real_life";
export type BenchmarkFailureStage = "pre_order" | "kitchen" | "judging" | "reporting";
export type BenchmarkAnswerStatus = "answered" | "withheld" | "failed" | "incomplete" | "infrastructure_error";
export type ServerMode = "managed" | "external";
export type Observability = "observable" | "not_observable";
export type HistoricalComparisonStatus = "exact_match" | "prompt_continuity_only" | "no_baseline";
export type JudgeAuthorityStatus = "authoritative" | "diagnostic" | "failed";

export interface ObservedNumber {
  value: number | null;
  observability: Observability;
  source: string | null;
}

export interface OpeningInspectionReceipt {
  required: boolean;
  status: "passed" | "skipped";
  command: string | null;
  durationMs: number | null;
  completedAtIso: string | null;
}

export interface UnifiedBenchmarkFixture {
  id: string;
  section: BenchmarkSectionId;
  category: string;
  prompt: string;
  evaluatorContext?: string;
  sourceVersion: string;
  sourceReference?: string;
  expectedRouteFamily?: string;
  historicalFixtureId?: string;
}

export interface PhaseTimingSnapshot {
  phaseId: string;
  status: string | null;
  retries: number | null;
  totalDurationMs: number | null;
  llmDurationMs: number | null;
  validationDurationMs: number | null;
  queueWaitMs: number | null;
  retryBackoffMs: number | null;
}

export interface ProofSnapshot {
  publicationState: string | null;
  terminalClass: string | null;
  deliveryState: string | null;
  proofRootHash: string | null;
  proofVersion: number | null;
  actualModel: string | null;
  actualProvider: string | null;
  recovered: boolean | null;
  recoveredBy: string | null;
  publicationId: string | null;
  publicationBodySha256: string | null;
  publicationBodyLength: number | null;
  publicationHashVerified: boolean | null;
  publicationLengthVerified: boolean | null;
  publicationIdVerified: boolean | null;
  observability: {
    proofRoot: Observability;
    terminalClass: Observability;
    modelProvider: Observability;
    recovery: Observability;
    publication: Observability;
  };
}

export interface RuntimeDiagnosticsSnapshot {
  sessionId: number | null;
  routeFamily: string | null;
  publicationState: string | null;
  terminalStatus: string | null;
  phaseTimings: PhaseTimingSnapshot[];
  retryCount: ObservedNumber;
  timeoutCount: ObservedNumber;
  continuationCount: ObservedNumber;
  semanticVerifierUnavailableCount: ObservedNumber;
  semanticRepairCount: ObservedNumber;
  semanticWholePhaseRerunCount: ObservedNumber;
  fallbackUsed: boolean | null;
  models: string[];
  providers: string[];
  proof: ProofSnapshot | null;
}

export interface UnifiedCollectedAnswer {
  schemaVersion: typeof UNIFIED_BENCHMARK_SCHEMA_VERSION;
  runId: string;
  fixtureId: string;
  section: BenchmarkSectionId;
  category: string;
  repetition: number;
  model: ModelId;
  modelVersion: string | null;
  promptHash: string;
  collectedAtIso: string;
  durationMs: number;
  status: BenchmarkAnswerStatus;
  output: string;
  error: string | null;
  failureStage: BenchmarkFailureStage | null;
  source: "live" | "frozen_reference";
  runtimePath: "public_session_api" | "direct_model_api";
  commitHash: string | null;
  tokenUsage?: { prompt: number; completion: number };
  resonance?: RuntimeDiagnosticsSnapshot;
}

export interface BenchmarkMethodologyIdentity {
  version: typeof UNIFIED_BENCHMARK_METHODOLOGY_VERSION;
  fixtureCatalogHash: string;
  rubricVersion: string;
  rubricHash: string;
  judgePanelIdentity: string;
  judgeCalibrationVersion: string;
  judgeCalibrationHash: string;
  aggregationVersion: typeof UNIFIED_BENCHMARK_AGGREGATION_VERSION;
  selectedModelSet: ModelId[];
  repetitionPolicy: {
    repetitions: number;
    historicalCompetitors: "frozen" | "live";
  };
  publicOutputCollectionContractVersion: typeof PUBLIC_OUTPUT_COLLECTION_CONTRACT_VERSION;
}

export interface JudgeAuthorityIdentity {
  judgeId: "judge_a" | "judge_b";
  requestedProvider: "openai" | "anthropic";
  requestedModel: string;
  actualProvider: "openai" | "anthropic" | null;
  actualModel: string | null;
  calibrationVersion: string;
  calibrationHash: string;
  approved: boolean;
}

export interface JudgePanelMember {
  model: ModelId;
  blindLabel: string;
  answerStatus: BenchmarkAnswerStatus;
  scorable: boolean;
  scoresA: RubricScoresWithTotal | null;
  scoresB: RubricScoresWithTotal | null;
  consensus: RubricScoresWithTotal | null;
}

export interface PairwisePreference {
  preferredLabel: string;
  overLabel: string;
}

export interface JudgePanelReceipt {
  authority: JudgeAuthorityIdentity;
  ranking: string[];
  pairwisePreferences: PairwisePreference[];
  scoresByLabel: Record<string, RubricScoresWithTotal>;
  reasoning: string | null;
  receiptHash: string;
}

export interface UnifiedJudgeResult {
  schemaVersion: typeof UNIFIED_BENCHMARK_SCHEMA_VERSION;
  runId: string;
  fixtureId: string;
  section: BenchmarkSectionId;
  category: string;
  repetition: number;
  judgeMode: "dual" | "single_a_only" | "single_b_only" | "none";
  authorityStatus: JudgeAuthorityStatus;
  panelMembers: JudgePanelMember[];
  judgeA: JudgePanelReceipt | null;
  judgeB: JudgePanelReceipt | null;
  consensusRanking: string[];
  consensusPairwisePreferences: PairwisePreference[];
  scoredAtIso: string;
}

export interface UnifiedBenchmarkConfig {
  sections: BenchmarkSectionId[];
  models: ModelId[];
  repetitions: number;
  concurrency: number;
  fixtureIds: string[] | null;
  limit: number | null;
  earlyStopFailures: number | null;
  historicalCompetitors: "frozen" | "live";
  serverMode: ServerMode;
  baseUrl: string;
  maxSessionMs: number | null;
  skipJudges: boolean;
  skipReadiness: boolean;
}

export interface UnifiedBenchmarkManifest {
  schemaVersion: typeof UNIFIED_BENCHMARK_SCHEMA_VERSION;
  runId: string;
  commitHash: string;
  sourceIdentity: {
    head: string;
    tree: string;
    sourceFingerprint: string;
    workingTreeDirty: boolean;
  };
  createdAtIso: string;
  fixtureCatalogHash: string;
  historicalFixtureVersion: string;
  realLifeFixtureVersion: string;
  historicalBaselinePath: string | null;
  openingInspection: OpeningInspectionReceipt;
  methodologyIdentity: BenchmarkMethodologyIdentity;
  judgeAuthority: {
    panelIdentity: string;
    requestedJudgeA: Omit<JudgeAuthorityIdentity, "actualProvider" | "actualModel" | "approved">;
    requestedJudgeB: Omit<JudgeAuthorityIdentity, "actualProvider" | "actualModel" | "approved">;
  };
  config: UnifiedBenchmarkConfig;
  runtimeContract: {
    resonanceEntryPoint: "/api/public/run";
    publicResponseEntryPoint: "/api/sessions/:id/public-response";
    sameRuntimePathForEveryResonanceOrder: true;
    specialCanaryPath: false;
    specialSmokePath: false;
    specialPilotPath: false;
  };
  trackedBenchmarkSourceHashes?: Record<string, string>;
  authorityHash?: string;
  durability?: {
    version: typeof UNIFIED_BENCHMARK_DURABILITY_VERSION;
    resumed: boolean;
    completionStatus: "in_progress" | "completed";
  };
}

export interface ModelSectionSummary {
  answered: number;
  unscored: number;
  averageScore: number | null;
  dimensionAverages: Record<string, number | null>;
  averageDurationMs: number | null;
}

export interface HistoricalComparisonResult {
  status: HistoricalComparisonStatus;
  baselinePath: string | null;
  methodologyMismatches: string[];
  deltas: Partial<Record<ModelId, number | null>>;
}

export interface UnifiedBenchmarkReport {
  schemaVersion: typeof UNIFIED_BENCHMARK_SCHEMA_VERSION;
  runId: string;
  generatedAtIso: string;
  manifest: UnifiedBenchmarkManifest;
  sections: Record<BenchmarkSectionId, {
    fixtureCount: number;
    models: Partial<Record<ModelId, ModelSectionSummary>>;
    categories: Record<string, Partial<Record<ModelId, number | null>>>;
  }>;
  historicalComparison: HistoricalComparisonResult;
  deliveryOutcomes: {
    certified: number;
    advisory: number;
    withheld: number;
    failed: number;
    incomplete: number;
    unknown: number;
  };
  judgeResults: Array<{
    fixtureId: string;
    section: BenchmarkSectionId;
    category: string;
    repetition: number;
    authorityStatus: JudgeAuthorityStatus;
    judgeMode: UnifiedJudgeResult["judgeMode"];
    judgeA: JudgeAuthorityIdentity | null;
    judgeB: JudgeAuthorityIdentity | null;
    rankings: {
      judgeA: string[] | null;
      judgeB: string[] | null;
      consensus: string[];
    };
    pairwise: {
      judgeA: PairwisePreference[] | null;
      judgeB: PairwisePreference[] | null;
      consensus: PairwisePreference[];
    };
    members: Array<{
      model: ModelId;
      blindLabel: string;
      answerStatus: BenchmarkAnswerStatus;
      consensusTotal: number | null;
    }>;
  }>;
  judgeSummary: {
    totalPanels: number;
    authoritativePanels: number;
    diagnosticPanels: number;
    failedPanels: number;
    actualModelsA: string[];
    actualModelsB: string[];
  };
  runtime: {
    totalOrders: number;
    averageOrderDurationMs: number | null;
    phaseAveragesMs: Record<string, number | null>;
    retries: number | null;
    timeouts: number | null;
    continuations: number | null;
    verifierUnavailable: number | null;
    semanticRepairs: number | null;
    wholePhaseReruns: number | null;
    observability: Record<string, Observability>;
    orders: Array<{
      fixtureId: string;
      section: BenchmarkSectionId;
      category: string;
      repetition: number;
      status: BenchmarkAnswerStatus;
      durationMs: number;
      publicationState: string | null;
      terminalStatus: string | null;
      phaseCount: number;
      retries: number | null;
      timeouts: number | null;
      verifierUnavailable: number | null;
      wholePhaseReruns: number | null;
    }>;
  };
  failures: Record<BenchmarkFailureStage, number>;
  integrity: {
    resonanceOrders: number;
    normalRuntimePathOrders: number;
    proofBearingTerminalOrders: number;
    publicationStatePresentOrders: number;
    allResonanceOrdersUsedNormalRuntimePath: boolean;
    authoritativeJudging: boolean;
  };
  durability?: {
    version: typeof UNIFIED_BENCHMARK_DURABILITY_VERSION;
    runId: string;
    status: "completed";
    ownershipState: "completion_sealed";
    resumed: boolean;
    authorityHash: string;
    manifestHash: string;
    cellCount: number;
    completedCellCount: number;
    judgedPanelCount: number;
    artifacts: Array<{
      cellId: string;
      kind: "order" | "judge";
      artifactHash: string;
    }>;
    completionHash: string;
    completedAtIso: string;
  };
}
