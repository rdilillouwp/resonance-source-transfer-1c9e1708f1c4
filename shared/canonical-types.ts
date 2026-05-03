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

export type EvidenceCategory = "verified_data" | "assumptions" | "inferred_patterns";
export type ReversibilityClass = "reversible" | "costly_to_reverse" | "irreversible";

export interface FalsifiabilityRecord {
  condition: string;
  timeframe: string;
  expectedImpact: string;
}

export interface PublicResponse {
  answer?: string;
  confidencePosture: ConfidencePosture;
  confidenceReason: string;
  whyImLeaningThisWay?: string[];
  whatWeakensThisAnswer?: string[];
  whatYouMayBeGettingWrong?: string[];
  /**
   * Task #964: Optional "Internal Disagreement" block. Surfaces only when
   * material disagreement exists between two viable conclusions. Renders
   * between `whatYouMayBeGettingWrong` and `whatWouldChangeThisAnswer`.
   */
  disagreement?: DisagreementRecord;
  whatWouldChangeThisAnswer?: string[];
  whatINeedFromYouNext?: string[];
  // ── Task #965: Artifact Intelligence — embedded signals ────────────────
  // Each field below is woven into an existing block (verdict / confidence
  // / action guidance) by the renderer. None introduce a new top-level
  // section. Strings flow through the banned-language sanitizer; arrays
  // and structured records are dropped wholesale if any required member
  // fails its quality gate.
  /** Single decision driver — rendered as a one-line tail of the answer block. */
  decisiveFactor?: string;
  /** Misuse-prevention sentence — appended to the confidence block. */
  scopeBoundary?: string;
  /** Compact list of evidence categories actually present in this run. */
  evidenceBasis?: EvidenceCategory[];
  /** Real-world consequence of acting — rendered as a tail of the answer block. */
  reversibility?: ReversibilityClass;
  /** Structured falsifiability record — only emitted when the quality gate accepts. */
  falsifiability?: FalsifiabilityRecord;
  /**
   * Task #1149: Truth Integrity Arbitration Layer metadata. Attached
   * by the assembler when the gate ran. Carries the locked metadata
   * schema (candidates considered, agreement type, consensus score,
   * coherence score, posture/confidence, dominant + fallback source).
   * The shape mirrors `TruthIntegrityMetadata` in
   * `shared/truth-integrity.ts` — kept loosely typed here so this
   * canonical-types module does not depend on the runtime engine.
   */
  /**
   * Task #1253 — Confidence-Aligned Resolution Layer (presentation only).
   * NON-authoritative. When `presentation.resolutionApplied=true` the
   * public viewer renders `presentation.resolvedPublicAnswer` instead
   * of `answer`; otherwise `answer` is rendered exactly as today.
   * Type imported via `import type` to keep this canonical-types
   * module free of runtime dependencies.
   */
  presentation?: import("./confidence-resolution").ConfidenceResolutionResult;
  truthIntegrity?: {
    chosenSource: "synth" | "recovery" | "none";
    candidateCount: number;
    consensusScore: number;
    agreementType: "strong" | "partial" | "none";
    coherenceScore: number;
    contradictionCount: number;
    confidenceAdjusted: boolean;
    fallbackUsed: boolean;
    withheld: boolean;
    repairDriftRejected: boolean;
    /**
     * Task #1153: confidence ceiling enforced by
     * `applyTruthIntegrityCeiling`. Tracks the gate's surviving
     * confidence tier ("none" < "low" < "medium" < "high"). The
     * ceiling is downgrade-only — assemblers and downstream code
     * may never raise the published tier above this value.
     */
    confidenceTier?: "none" | "low" | "medium" | "high";
  };
}

// ---------------------------------------------------------------------------
// Disagreement registry contract (task #964)
//
// The detector emits a DisagreementRecord ONLY when:
//   - two viable candidate conclusions exist with materially different
//     decisions (different actions / different recommendations),
//   - both paths pass validation,
//   - the confidence gap is below the dominance threshold,
//   - no decisive-factor dominance has already collapsed the decision.
//
// The resolution must name the decisive factor in plain decision-consequence
// language. Vague phrasings ("stronger", "more compelling", "better overall",
// "just feels right") are rejected — when the resolution can't be clearly
// explained, the entire block is suppressed and the response downgrades via
// the honest-failure path.
// ---------------------------------------------------------------------------

export type DisagreementDecisiveFactor =
  | "risk"
  | "timing"
  | "reversibility"
  | "cost"
  | "evidence";

export interface DisagreementCandidate {
  /** One-sentence statement of the action this path recommends. */
  decision: string;
  /** Short, public-safe rationale for this path. */
  reasoning: string;
  /** 0..1 — the path's own confidence in itself. */
  confidence: number;
  /** Whether this candidate cleared validation. Both must be true to surface. */
  passesValidation: boolean;
  /** Optional: factor that decisively favors this path, if known. */
  decisiveFactor?: DisagreementDecisiveFactor | null;
}

export interface DisagreementRecord {
  /** First viable path. */
  pathA: { decision: string; reasoning: string };
  /** Second viable path (materially different decision). */
  pathB: { decision: string; reasoning: string };
  /**
   * Plain decision-consequence explanation of which path was chosen and
   * why — must name the decisive factor (risk / timing / reversibility /
   * cost / evidence). Vague language is rejected by the detector.
   */
  resolution: string;
  decisiveFactor: DisagreementDecisiveFactor;
}

// ---------------------------------------------------------------------------
// InternalAssessment contract (task #772)
//
// Produced by the assessment layer (complexity classifier + answerability
// evaluator + challenge detector) and consumed by the response generators.
// All string fields are public-safe — no internal layer names, raw scores,
// or proprietary engine terms. Numeric/raw scores stay inside the modules
// that compute them; only the band/class and sanitized signals propagate.
// ---------------------------------------------------------------------------

export type PromptComplexity = "simple" | "moderate" | "heavy";
export type AnswerabilityBand = "low" | "qualified" | "strong";

export interface InternalAssessment {
  complexity: PromptComplexity;
  answerability: AnswerabilityBand;
  supportSignals: string[];
  weaknessSignals: string[];
  missingInputs: string[];
  challengeFindings: string[];
  blockedConclusion?: string;
  // ── Task #774: shadow-feature public surface fields ───────────────────
  // Each field below is the public-safe summary of an internal capability
  // that was already running silently. The assembler routes them into the
  // appropriate PublicResponse blocks. All strings must already be passed
  // through the public-surface translator (no internal phase names, no
  // module names, no scoring formulas, no proprietary terms).
  /** "Key constraints shaping this answer: …" → whyImLeaningThisWay */
  extractedConstraints?: string[];
  /** "Internal tension I found in your framing: …" → whatWeakensThisAnswer */
  internalTensions?: string[];
  /** "What this conclusion is actually resting on: …" → whyImLeaningThisWay */
  groundingSources?: string[];
  /** "Where the input wasn't enough: …" → whatWouldChangeThisAnswer */
  insufficiencyNotes?: string[];
  /** "What I rejected before settling here: …" → whyImLeaningThisWay (only when it changed the answer). */
  rejectedAlternatives?: string[];
  /** "Why other paths collapse: …" → whatYouMayBeGettingWrong (only when paths actually collapse). */
  inevitabilityNotes?: string[];
  /**
   * Task #964: Top two viable candidate conclusions preserved before the
   * single-conclusion collapse. The disagreement detector inspects this
   * field; absence ≡ no candidates ≡ no disagreement block.
   */
  topTwoCandidates?: DisagreementCandidate[];
  // ── Task #965: Artifact Intelligence — assessment-side carriers ────────
  // Raw signal candidates that downstream generators turn into PublicResponse
  // embedded fields. The evaluator/synthesizer fills these in when the
  // information is available; absent fields simply suppress the corresponding
  // public signal (no defaults, no filler).
  /** Single sentence the synthesizer believes is the decision driver. */
  decisiveFactorCandidate?: string;
  /** Misuse-prevention sentence; only meaningful when boundaryRequired is true. */
  scopeBoundaryCandidate?: string;
  /** Whether scope boundary is required (assumption-dependent / misuse-prone). */
  boundaryRequired?: boolean;
  /** Evidence categories actually present in the run. */
  evidenceCategories?: EvidenceCategory[];
  /** Reversibility derived from the recommended action; null when ambiguous. */
  recommendedActionReversibility?: ReversibilityClass | null;
  /** Candidate falsifiability record before the quality gate runs. */
  falsifiabilityCandidate?: FalsifiabilityRecord;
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

// ── Task #753: Phase Degradation Contract ───────────────────────────────────
//
// Every phase result must carry an explicit degradation marker so that trust
// degradation is a first-class signal that propagates phase → run → certificate
// → UI. A phase that fell back to a default value MUST set used=true with a
// reason and the layer that fell back. Required-enforcement layers force a
// run-level downgrade to "degraded"; optional-enhancement layers are recorded
// for observability but do not block certification by themselves.

/** Severity controls whether this degradation alone forces a run-level downgrade. */
export type PhaseDegradationSeverity = "required" | "optional";

/**
 * Canonical per-phase degradation marker. Attached to phase result envelopes
 * AND aggregated on session.adaptiveIntelligence.phaseDegradations[].
 */
export interface PhaseDegradation {
  /** True when the phase fell back to a default / fail-open value. */
  used: boolean;
  /** Short, sanitizable reason (no internal stack traces, no PII). */
  reason: string;
  /**
   * Layer identifier of the subsystem that fell back. Must match one of the
   * canonical identifiers in REQUIRED_ENFORCEMENT_LAYERS or be a free-form
   * optional-enhancement identifier (e.g. "telemetry.event-log").
   */
  layer: string;
  /** Whether this layer's degradation alone blocks certification. */
  severity: PhaseDegradationSeverity;
  /** Phase id this degradation occurred in, if known. */
  phaseId?: string | null;
  /** Unix ms timestamp. */
  timestamp: number;
}
