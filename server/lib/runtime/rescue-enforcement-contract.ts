/**
 * Task #1823A Part 2 — Rescue Path Enforcement Contract (PATH B)
 *
 * The audit-log rescue path (Task #1478) promotes a failed session to advisory
 * when a substantive body is found in phase_passed audit logs. This path
 * deliberately bypasses synthesizeFinalAnswer() — PATH B by design — because
 * the synthesis engine itself was either unavailable or produced no usable
 * output for the session being rescued.
 *
 * PATH B has a different but equivalent enforcement stack. This module is the
 * single authoritative specification of that stack, documenting which layers
 * are applied, which are intentionally skipped, and why each decision is
 * correct and architecturally necessary.
 */

// ─── Enforcement Stack Type ───────────────────────────────────────────────────

/**
 * Documents the full enforcement state of a single rescue-path publication.
 * All fields in this interface represent checkpoints that MUST be resolved
 * before the rescue body is published. Missing required layers = rescue blocked.
 */
export interface RescueEnforcementStack {
  /**
   * APPLIED: sanitizePublicOutput() strips ADES markers, internal protocol
   * vocabulary, phase labels, and other containment-boundary content from
   * the rescued audit-log body before any further processing.
   */
  outputSanitizationApplied: boolean;

  /**
   * APPLIED: containsNonDeliverableArtifact() verifies the sanitized body
   * contains no residual non-deliverable artifacts. A non-null return value
   * causes the rescue body to be rejected entirely.
   */
  nonDeliverableArtifactChecked: boolean;

  /**
   * APPLIED: applyFinalLanguageSharpening() enforces the route-family-aware
   * language quality bar — tone, specificity, directness — on the rescue body.
   * Non-blocking: sharpening failure preserves the sanitized body, it does not
   * abort the rescue.
   */
  languageSharpeningApplied: boolean;

  /**
   * ARCHITECTURALLY BLOCKED — see RESCUE_SKIPPED_LAYERS_JUSTIFICATION below.
   *
   * applySynthesisCorrectionLayerMemoized() operates on a DecisionState
   * struct produced by the synthesis pipeline. PATH B rescues a raw string
   * from audit logs — there is no DecisionState to pass. Calling this layer
   * with a synthetic DecisionState would produce undefined behavior and
   * is explicitly rejected.
   *
   * Layer substitute: applyFinalLanguageSharpening() serves as the output-
   * quality enforcement gate for rescue bodies. Its route-family-aware
   * sharpening rules cover the language-quality guarantees that the correction
   * layer's final-pass enforcement provides on the synthesis path.
   */
  synthesisCorrectionLayerBlockedByArchitecture: true;

  /**
   * APPLIED: resolveTerminalOutcome() and the truth-integrity gate resolve
   * the canonical publication state (advisory vs failed) based on body
   * substantiveness and the rescue eligibility conditions.
   */
  publicationStateResolved: boolean;

  /**
   * APPLIED: persistTerminalOutcome() stamps the governance contract
   * signature, integrity score, and canonical terminal triple into the
   * session record. No rescue body bypasses this gate.
   */
  governanceContractStamped: boolean;

  /**
   * SKIPPED — see RESCUE_SKIPPED_LAYERS_JUSTIFICATION below.
   *
   * The adversarial layer validates decision-hypothesis pairs produced by the
   * synthesis engine. PATH B output is not hypothesis-derived.
   */
  adversarialValidationSkipped: true;

  /**
   * SKIPPED — see RESCUE_SKIPPED_LAYERS_JUSTIFICATION below.
   *
   * Inter-phase coherence validation compares the synthesis output against
   * per-phase outputs. The rescue body IS a per-phase output — there is no
   * independent synthesis result to compare it against.
   */
  coherenceValidationSkipped: true;
}

// ─── Required Layers ─────────────────────────────────────────────────────────

/** Layers that MUST be confirmed before a rescue body is published. */
export const RESCUE_REQUIRED_LAYERS: ReadonlyArray<keyof RescueEnforcementStack> = [
  "outputSanitizationApplied",
  "nonDeliverableArtifactChecked",
  "languageSharpeningApplied",
  "synthesisCorrectionLayerBlockedByArchitecture",
  "publicationStateResolved",
  "governanceContractStamped",
] as const;

// ─── Skipped Layers Justification ────────────────────────────────────────────

/** Canonical justification for each intentionally-skipped layer. */
export const RESCUE_SKIPPED_LAYERS_JUSTIFICATION: Readonly<
  Record<"adversarialValidationSkipped" | "coherenceValidationSkipped", string>
> = {
  adversarialValidationSkipped:
    "The adversarial validation layer (Task #887) validates decision-hypothesis " +
    "pairs produced by synthesizeFinalAnswer(). PATH B output is promoted directly " +
    "from an audit-log phase body — no hypothesis set exists. The layer is " +
    "architecturally inapplicable; applying it to a raw string would produce " +
    "undefined behavior that would silently degrade output quality, not improve it.",

  coherenceValidationSkipped:
    "Inter-phase coherence validation (Task #1244) compares the synthesis output " +
    "against the last phase output to detect drift. The rescue body IS the last " +
    "phase output — comparing it against itself is a tautology. Coherence is " +
    "implicitly satisfied because the promoted body originates from a phase_passed " +
    "audit-log entry, which was validated as coherent at phase execution time.",
} as const;

// ─── Architecture Gap Record ─────────────────────────────────────────────────

/**
 * Formally records the architecture gap between PATH A (synthesis path) and
 * PATH B (rescue path) for the synthesis correction layer.
 *
 * This record is immutable. Any future work to close this gap must update
 * this constant and add corresponding tests.
 */
export const SYNTHESIS_CORRECTION_ARCHITECTURE_GAP: Readonly<{
  gapId: string;
  affectedLayer: string;
  reason: string;
  substitute: string;
  trackingTask: string;
  closureCondition: string;
}> = {
  gapId: "RESCUE_PATH_NO_DECISION_STATE",
  affectedLayer: "applySynthesisCorrectionLayerMemoized",
  reason:
    "applySynthesisCorrectionLayerMemoized requires a fully-hydrated DecisionState " +
    "struct (inputType, decisionMode, dominantConstraint, constraintSelection, " +
    "why, execution, monitoring, ...). The audit-log rescue path operates on a " +
    "raw string extracted from phase_passed logs. No DecisionState is available. " +
    "Constructing a synthetic DecisionState from partial session metadata would " +
    "produce incorrect, misleading correction-layer output.",
  substitute:
    "applyFinalLanguageSharpening() is applied after sanitizePublicOutput(). " +
    "It enforces route-family-aware language quality (tone, specificity, " +
    "directness, length) which covers the final-pass output quality enforcement " +
    "that the correction layer provides on the synthesis path. Containment and " +
    "structural rules are enforced by sanitizePublicOutput() and " +
    "containsNonDeliverableArtifact() upstream.",
  trackingTask: "Task #1823A Part 2",
  closureCondition:
    "The gap can be closed if a future task reconstructs a minimal DecisionState " +
    "from the session's adaptive intelligence blob at rescue time. Until that " +
    "reconstruction is verified as safe and semantically correct, this gap " +
    "remains intentionally open per PATH B design.",
} as const;

// ─── Validation ───────────────────────────────────────────────────────────────

export interface RescueEnforcementResult {
  passed: boolean;
  missingLayers: string[];
  rescuedBodyLength: number;
  stack: Partial<RescueEnforcementStack>;
}

/**
 * Validates that a rescue enforcement stack is complete before the rescued
 * body is published. Returns `passed=false` and lists any missing required
 * layers if the stack is incomplete.
 *
 * This function is INFORMATIONAL — the actual enforcement gates run inline
 * in finalization-gate.ts. This function exists to provide a verifiable,
 * testable assertion of the contract in test suites.
 */
export function validateRescueEnforcement(
  stack: Partial<RescueEnforcementStack>,
  rescuedBody: string | null,
): RescueEnforcementResult {
  const missingLayers: string[] = [];
  for (const layer of RESCUE_REQUIRED_LAYERS) {
    if (!stack[layer]) {
      missingLayers.push(layer);
    }
  }
  return {
    passed: missingLayers.length === 0 && !!rescuedBody && rescuedBody.length >= 500,
    missingLayers,
    rescuedBodyLength: rescuedBody?.length ?? 0,
    stack,
  };
}

/**
 * Constructs the canonical enforcement stack for a completed rescue-path
 * publication. This is called after all rescue layers have been applied
 * to produce the audit-trail record.
 */
export function buildRescueEnforcementStack(opts: {
  sanitizationApplied: boolean;
  nonDeliverableChecked: boolean;
  sharpeningApplied: boolean;
  publicationResolved: boolean;
  governanceStamped: boolean;
}): RescueEnforcementStack {
  return {
    outputSanitizationApplied: opts.sanitizationApplied,
    nonDeliverableArtifactChecked: opts.nonDeliverableChecked,
    languageSharpeningApplied: opts.sharpeningApplied,
    synthesisCorrectionLayerBlockedByArchitecture: true,
    publicationStateResolved: opts.publicationResolved,
    governanceContractStamped: opts.governanceStamped,
    adversarialValidationSkipped: true,
    coherenceValidationSkipped: true,
  };
}
