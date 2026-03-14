export interface Asset {
  assetId: string;
  createdAt: string;
  protocolVersion: string;
  sourceType: "text" | "image" | "mixed";
  sourceReference: string;
}

export interface LiteralObservation {
  surfaceLayer: string;
  structuralLayer: string;
  contextualLayer: string;
  compositionalAnalysis: string;
  detailInventory: string;
}

export interface SymbolicInterpretation {
  ironyAndContradiction: string;
  nostalgiaAndMemory: string;
  identitySubtext: string;
  protestAndDefiance: string;
  metaphoricalContent: string;
  emotionalProjection: string;
  symbolicThesis: string;
  uncertaintyFlags: string[];
}

export interface CopyVariants {
  variantA: string;
  variantB: string;
  variantC: string;
}

export interface TitleSuggestions {
  titles: string[];
}

export interface TagBlocks {
  uwpTags: string[];
  stealthTags: string[];
  wixTags: string[];
  instagramHashtags: string[];
}

export interface IdentityStatus {
  tier: number;
  confidence: string;
  rationale: string;
  overrideStatus: null;
}

export interface LegalTier {
  tier: number;
  rationale: string;
  warnings: string[];
  routingFlags: string[];
}

export interface CanonicalValidationResult {
  passed: boolean;
  errors: string[];
  correctionsApplied: number;
  repassTriggered: boolean;
}

export interface CanonicalAuditLog {
  timestamp: string;
  assetId: string;
  passesCompleted: number;
  corrections: number;
  hardlocks: number;
  userOverrides: number;
  logicTests: number;
  finalStatus: string;
}

export interface IsolationCheck {
  contaminationDetected: boolean;
  memoryReferenceUsed: boolean;
  executionIntegrity: boolean;
}

export interface PsychPhaseSection {
  raw: string;
  summary: string;
  keyFindings: string[];
}

export interface PsychologicalProfile {
  literalObservation: PsychPhaseSection;
  symbolicParsing: PsychPhaseSection;
  emotionalToneMapping: PsychPhaseSection;
  traumaSignalReconstruction: PsychPhaseSection;
  identityTiering: PsychPhaseSection;
  psychographicResonanceMap: PsychPhaseSection;
  therapeuticReadiness: PsychPhaseSection;
  traumaSequenceUnpacking: PsychPhaseSection;
  relationshipCompatibilityMap: PsychPhaseSection;
  healingGateway: PsychPhaseSection;
}

export interface OutputBundle {
  sessionId: number;
  generatedAt: string;
  asset: Asset;
  analysisProfile?: "commercial" | "creative" | "analysis" | "psych";
  literalObservation: LiteralObservation;
  symbolicInterpretation: SymbolicInterpretation;
  copyVariants: CopyVariants;
  titleSuggestions: TitleSuggestions;
  tagBlocks: TagBlocks;
  identityStatus: IdentityStatus;
  legalTier: LegalTier;
  psychologicalProfile?: PsychologicalProfile;
  validationResult: CanonicalValidationResult;
  auditLog: CanonicalAuditLog;
  isolationCheck: IsolationCheck;
}

export type RuntimeLayerType =
  | "phase_output"
  | "audit_log"
  | "repass_directive"
  | "deployment_guidance"
  | "emergent_note";

export type VisibilityLevel =
  | "user_safe"
  | "admin_only"
  | "founder_only"
  | "internal_runtime";

export interface RuntimeLayerBlock {
  id: string;
  layer_type: RuntimeLayerType;
  layer_title: string;
  source_phase: string | null;
  source_scope: string;
  generation_reason: string;
  visibility_level: VisibilityLevel;
  content: string;
  locked: boolean;
  timestamp: string;
}

export interface RuntimeLayerSummary {
  sessionId: number;
  generatedAt: string;
  counts: Record<RuntimeLayerType, number>;
  blocks: RuntimeLayerBlock[];
}
