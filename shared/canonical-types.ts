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

/**
 * Task #757 — Public synthesis-progress schema.
 * Streams named substeps of the synthesis pass to non-admin users so the
 * "synthesizing" view shows real, sanitized progress instead of a generic
 * placeholder. Step names must be public-safe (no internal layer names).
 */
export interface SynthesisStep {
  /** Stable id, e.g. "primary", "intent_check", "decision_stability" */
  id: string;
  /** Public-safe display name, e.g. "Compiling primary draft" */
  name: string;
  status: "running" | "complete" | "failed";
  /** Optional sanitized summary of the step's work product. Capped to 240 chars. */
  sanitizedSummary?: string;
  /** Optional progress count, e.g. {current: 3, total: 4} for "3 of 4 evaluated". */
  count?: { current: number; total: number };
  startedAt: number;
  completedAt?: number;
}

export interface RuntimeLayerSummary {
  sessionId: number;
  generatedAt: string;
  counts: Record<RuntimeLayerType, number>;
  blocks: RuntimeLayerBlock[];
}

// ---------------------------------------------------------------------------
// PublicResponse contract (task #761 scaffolding)
//
// This is the typed shape that public endpoints (session fetch, verify,
// certificate) will eventually return in place of the legacy synthesized
// string + sanitizer-chain output. It is intentionally narrow: it has no
// field that can carry an internal phase name, layer name, or proprietary
// engine term. Generators that produce a PublicResponse are responsible for
// not embedding such terms in their string fields.
//
// The schema, the response generators, and the assembler that wires them
// together ship under a default-off feature flag (see
// server/lib/runtime/feature-flags.ts). Until the flag is flipped on (and
// only after the validation program signs off), the existing sanitizer
// chain remains the source of truth for public output.
// ---------------------------------------------------------------------------

export type ConfidencePosture =
  | "not_enough_signal"
  | "useful_but_conditional"
  | "strongly_supported";

export interface PublicResponse {
  answer?: string;
  confidencePosture: ConfidencePosture;
  confidenceReason: string;
  whyImLeaningThisWay?: string[];
  whatWeakensThisAnswer?: string[];
  whatYouMayBeGettingWrong?: string[];
  whatWouldChangeThisAnswer?: string[];
  whatINeedFromYouNext?: string[];
}

// ---------------------------------------------------------------------------
// Narration sidebar (task #755)
// ---------------------------------------------------------------------------

export type NarrationKind =
  | "pre_scan"
  | "self_correction"
  | "inevitability"
  | "constraint_extraction"
  | "evidence_grounding"
  | "phase_skipped"
  | "fallback"
  | "confidence_backing";

export interface NarrationEntry {
  id: string;
  kind: NarrationKind;
  phase: string | null;
  summary: string;
  detail: string | null;
  timestamp: string;
  // Optional public-facing fields per task #755 spec.
  // `evidence` carries short user-safe excerpts (e.g. citation snippets,
  // dominant constraint name); `count` carries a relevant integer (e.g.
  // number of contradictions resolved, depth-escalation level reached).
  evidence?: string[] | null;
  count?: number | null;
}
