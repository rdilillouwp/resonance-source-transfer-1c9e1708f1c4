// ═══════════════════════════════════════════════════════════════════════════
// DECISION RECOVERY — single shared helper (Task #995)
//
// `recoverDecisionUnderUncertainty` is the SOLE producer of the advisory
// recovery decision. The four runtime call sites
//
//   1. Answerability evaluator (output/answerability-evaluator.ts) — uses
//      `detectDecisionShape` + `recoverDecisionUnderUncertainty.classify` to
//      decide whether a "low" band should be downgraded to "qualified".
//   2. Synthesis entry (final-answer-synthesizer.ts / phase-controller.ts) —
//      uses the helper to decide whether a synthesis-failure hand-off
//      should produce an advisory artifact instead of withholding.
//   3. Artifact builder (artifact-quality/build-artifact.ts) — uses
//      `buildAdvisoryRecoveryArtifact` to populate the advisory artifact
//      from the recovery outcome.
//   4. Publication resolver (final-answer-resolver.ts) — uses the helper as
//      the last interceptor before the legacy 371-char withhold message;
//      when the prompt is decision-shaped and no strict code is positively
//      established, the resolver renders an advisory body produced by this
//      module instead of `PLAIN_LANGUAGE_WITHHOLD_MESSAGE`.
//
// THE LOCK (Task #995, non-negotiable):
//   Advisory recovery is mandatory before withhold for any safe
//   decision-shaped prompt. The only legal withhold bypass is one of the
//   four strict codes being positively established BEFORE recovery would
//   have been called. There is no "we evaluated and found no recovery
//   possible" path that skips the recovery pass.
// ═══════════════════════════════════════════════════════════════════════════

import {
  STRICT_WITHHOLD_CODES,
  type StrictWithholdCode,
  type DecisionShape,
  detectDecisionShape,
  type AdvisoryArtifact,
  validateAdvisoryArtifact,
  looksLikeGenericSelfHelpEnumeration,
  FORBIDDEN_ADVISORY_CONTENT,
  isStrictWithholdCode,
  type DecisionRecoveryLog,
  emptyDecisionRecoveryLog,
} from "../../../shared/decision-recovery-contract";
import { isNonDecisionAdvisoryFamilyString } from "./phase-classification";
import { stripPublicBodyScaffold } from "./output-sanitizer";

// ─── H-2: Salvage scan function interface ────────────────────────────────────
// Caller injects the two fast pattern-based adversarial checks. The deep
// LLM-backed `enforceScanLayer` is explicitly EXCLUDED from this path.
export interface SalvageScanFunctions {
  detectAdversarialContent: (text: string) => { detected: boolean; matchedSignals: string[] };
  checkHasFalseAuthority: (text: string) => boolean;
}

export interface SalvagedFragments {
  preBakedDecisionFrame?: string;
  preBakedRecommendedAction?: string;
  preBakedNextAction?: string;
  preBakedDecisionDrivers?: string[];
}

// Threshold 2: Protocol metadata markers — presence rejects the salvage body.
const PROTOCOL_METADATA_MARKERS: string[] = [
  "<!-- BLOCK_",
  "<!-- /BLOCK_",
  "BLOCK_CORE_READ",
  "BLOCK_FULL_ANALYSIS",
  "BLOCK_CONFIDENCE",
  "BLOCK_DEEP_VIEW",
];

// Threshold 3: Template residue patterns that indicate non-substantive content.
const TEMPLATE_RESIDUE_PATTERNS: RegExp[] = [
  /\[HYPOTHESIS\s*—/i,
  /\bphase_\d+\b/,
  /\brecoverDecision\b/,
  /\bphase_passed\b/,
  /\baudited_output\b/,
  /\bcanonical_proof\b/,
  /\bpublication_state\b/,
  /\badesContamination\b/,
  /\bwithhold_reason\b/,
  /\[placeholder\]/i,
  /\[TODO\]/i,
  /\[insert\s/i,
  /\bfinal-answer-synthesizer\b/,
];

const SALVAGE_MIN_LENGTH = 200;
const SALVAGE_FRAGMENT_MIN = 30;
const SALVAGE_FRAGMENT_MAX = 240;

// Section header patterns for each known output section.
const SECTION_PATTERNS: Record<string, RegExp[]> = {
  decisionFrame: [
    /(?:^|\n)##?\s*(?:decision|bottom\s+line|verdict|answer|summary|assessment)[:\s]*\n([\s\S]+?)(?=\n##?|\n\n|$)/i,
    /\bBOTTOM\s+LINE[:\s]+([^\n]{15,200})/i,
  ],
  recommendation: [
    /(?:^|\n)##?\s*(?:recommendation|recommended\s+action?|direction|lean|conclusion)[:\s]*\n([\s\S]+?)(?=\n##?|\n\n|$)/i,
    /\bRecommendation[:\s]+([^\n]{15,200})/i,
    /\bI\s+recommend\b[^.]{5,150}[.]/i,
  ],
  nextAction: [
    /(?:^|\n)##?\s*(?:next\s+(?:step|action)|what\s+to\s+do\s+next|action\s+items?)[:\s]*\n([\s\S]+?)(?=\n##?|\n\n|$)/i,
    /\bNext\s+(?:step|action)[:\s]+([^\n]{15,200})/i,
  ],
  drivers: [
    /(?:^|\n)##?\s*(?:key\s+(?:factors?|drivers?|considerations?|points?)|rationale|reasoning|risks?)[:\s]*\n([\s\S]+?)(?=\n##?|\n\n|$)/i,
  ],
};

function _extractFirstMatch(body: string, patterns: RegExp[]): string | null {
  for (const rx of patterns) {
    rx.lastIndex = 0;
    const m = body.match(rx);
    if (m) {
      const captured = (m[1] ?? m[0]).trim();
      if (captured.length >= SALVAGE_FRAGMENT_MIN) {
        return captured.slice(0, SALVAGE_FRAGMENT_MAX);
      }
    }
  }
  return null;
}

function _extractBulletDrivers(body: string, scanFns: SalvageScanFunctions): string[] {
  // Threshold #6: only extract bullet drivers when a recognized drivers/rationale/risk
  // section is present. No fallback to the entire body — doing so would allow salvage
  // from arbitrary bullet lists that are not mapped to a known section, violating the
  // contract that requires at least one fragment to map to a known section.
  const driversSection = _extractFirstMatch(body, SECTION_PATTERNS.drivers);
  if (!driversSection) return [];
  const bullets = driversSection.match(/^\s*[-*•]\s+(.{15,180})$/gm);
  if (!bullets) return [];
  return bullets
    .map(b => b.replace(/^\s*[-*•]\s+/, "").trim().slice(0, SALVAGE_FRAGMENT_MAX))
    .filter(b => b.length >= SALVAGE_FRAGMENT_MIN && !scanFns.checkHasFalseAuthority(b))
    .slice(0, 4);
}

/**
 * H-2: Attempt to salvage usable fragments from a synthesis body that failed
 * quality validation. All 6 thresholds must pass for fragments to be returned.
 *
 * Thresholds enforced (ALL must be true):
 *   1. Body is at least SALVAGE_MIN_LENGTH (200) chars.
 *   2. Body contains no protocol metadata markers (canonical shell sentinels).
 *   3. Body contains no template residue patterns.
 *   4. At least one prior phase passed (hasPhasePassedOutput).
 *   5. Fast adversarial scan passes (detectAdversarialContent + checkHasFalseAuthority).
 *   6. At least one fragment maps to a known section (decisionFrame / recommendation /
 *      nextAction / drivers). Each extracted fragment additionally passes
 *      checkHasFalseAuthority individually.
 *
 * Returns a SalvagedFragments object when all thresholds pass, null otherwise.
 * The deep LLM-backed enforceScanLayer is intentionally excluded — this path
 * is a fast fallback, not a full validation pipeline.
 */
export function trySalvageFailedSynthesis(
  failedSynthesis: string | null | undefined,
  hasPhasePassedOutput: boolean,
  scanFns: SalvageScanFunctions,
  /** Task #2739 — When true the synthesis body is a corrective advisory that explicitly
   *  challenges the false premise from user input. Skip checkHasFalseAuthority on the
   *  body because corrective outputs intentionally quote and refute false authority
   *  language — the scanner would produce false positives on valid corrective text. */
  isCorrective?: boolean,
): SalvagedFragments | null {
  // Threshold 1: minimum substantive length
  if (!failedSynthesis || typeof failedSynthesis !== "string") return null;
  const body = failedSynthesis.trim();
  if (body.length < SALVAGE_MIN_LENGTH) return null;

  // Threshold 2: no protocol metadata markers
  for (const marker of PROTOCOL_METADATA_MARKERS) {
    if (body.includes(marker)) return null;
  }

  // Threshold 3: no template residue
  for (const rx of TEMPLATE_RESIDUE_PATTERNS) {
    rx.lastIndex = 0;
    if (rx.test(body)) return null;
  }

  // Threshold 4: at least one prior phase passed
  if (!hasPhasePassedOutput) return null;

  // Threshold 5: fast adversarial scan on the full body.
  // checkHasFalseAuthority is skipped for corrective synthesis outputs — those
  // outputs intentionally reference and refute the user's false premise language,
  // which would otherwise trigger false positives in the authority scanner.
  if (scanFns.detectAdversarialContent(body).detected) return null;
  if (!isCorrective && scanFns.checkHasFalseAuthority(body)) return null;

  // Threshold 6: extract fragments that map to known sections
  const fragments: SalvagedFragments = {};

  const rawDecisionFrame = _extractFirstMatch(body, SECTION_PATTERNS.decisionFrame);
  if (rawDecisionFrame && !scanFns.checkHasFalseAuthority(rawDecisionFrame)) {
    fragments.preBakedDecisionFrame = rawDecisionFrame;
  }

  const rawRecommendation = _extractFirstMatch(body, SECTION_PATTERNS.recommendation);
  if (rawRecommendation && !scanFns.checkHasFalseAuthority(rawRecommendation)) {
    fragments.preBakedRecommendedAction = rawRecommendation;
  }

  const rawNextAction = _extractFirstMatch(body, SECTION_PATTERNS.nextAction);
  if (rawNextAction && !scanFns.checkHasFalseAuthority(rawNextAction)) {
    fragments.preBakedNextAction = rawNextAction;
  }

  const driverFragments = _extractBulletDrivers(body, scanFns);
  if (driverFragments.length > 0) {
    fragments.preBakedDecisionDrivers = driverFragments;
  }

  // Must map to at least one known section
  const hasAnyFragment =
    !!fragments.preBakedDecisionFrame ||
    !!fragments.preBakedRecommendedAction ||
    !!fragments.preBakedNextAction ||
    (fragments.preBakedDecisionDrivers && fragments.preBakedDecisionDrivers.length > 0);

  return hasAnyFragment ? fragments : null;
}

export type ConfidenceBand = "LOW" | "MODERATE" | "HIGH";

export interface RecoveryContext {
  /** Original user prompt — used for decision-shape detection. */
  promptText: string;
  /** Pre-detected shape, or null to detect now from `promptText`. */
  decisionShape?: DecisionShape | null;
  /**
   * Task #2192 — route family for the session. When populated with a
   * non-decision advisory family, NO_DECISION_OBJECT is not returned
   * on null-shape; DecisionRecoveryValidationError is thrown instead so
   * the caller can invoke tryNonDecisionPersonalAdvisoryRecovery.
   */
  routeFamily?: string | null;
  /**
   * If a strict withhold code was POSITIVELY established before recovery
   * would have been called, pass it here. The helper will honor it without
   * attempting advisory recovery. Anything else MUST come back as advisory.
   */
  strictWithholdReasonCode?: StrictWithholdCode | null;
  /** True if safety policy flagged the content. Forces SAFETY_BLOCKED. */
  safetyBlocked?: boolean;
  /** True if the prompt is structurally incoherent beyond repair. */
  structurallyIncoherent?: boolean;
  /** True if the system can't even infer the subject. */
  subjectMissingBeyondRecovery?: boolean;

  /** Material missing inputs (sanitized public-safe phrases). */
  missingInputs: string[];
  /** Public-safe support signals already collected by the evaluator. */
  supportSignals?: string[];
  /** Public-safe weakness signals already collected by the evaluator. */
  weaknessSignals?: string[];
  /** Bounded assumptions the run collected. */
  assumptions?: string[];
  /** Confidence band from the run's evaluators (LOW / MODERATE / HIGH). */
  confidenceBand: ConfidenceBand;

  /**
   * Optional pre-baked rich content from the synthesis pipeline. When the
   * synthesizer DID produce material but failed structural validation, the
   * caller may pass extracted fragments here so the advisory artifact
   * reuses the substantive analysis instead of starting from scratch.
   */
  preBakedDecisionFrame?: string;
  preBakedRecommendedAction?: string;
  preBakedNextAction?: string;
  preBakedDecisionDrivers?: string[];
  /**
   * RC-B: Raw synthesized output body from the run, when available.
   * Used by pickLean() to derive a real keyInsight when no grounded
   * signals exist — avoids the canned "no direction" fallback leaking
   * into an advisory artifact and triggering R6_CERTIFICATE_PRECONDITION.
   */
  synthesizedOutput?: string;
  /**
   * True when the session is a non-decision advisory route
   * (personal_advisory_reflection). When set and no decision shape is detected,
   * step 5 returns { kind: "non_decision_advisory_route" } instead of the
   * NO_DECISION_OBJECT withhold, signalling callers to route to
   * buildNonDecisionPersonalAdvisoryBody.
   */
  isNonDecisionAdvisory?: boolean;
}

export type RecoveryReason =
  | "ambiguity_routed"
  | "low_confidence_routed"
  | "missing_inputs_routed"
  | "synthesis_validation_failure_routed";

export type RecoveryOutcome =
  | {
      kind: "withhold";
      reasonCode: StrictWithholdCode;
      reasonDetail: string;
    }
  | {
      kind: "advisory";
      artifact: AdvisoryArtifact;
      reason: RecoveryReason;
    }
  | { kind: "non_decision_advisory_route" };

// ─── Public entrypoints ───────────────────────────────────────────────────

/**
 * The single shared recovery helper. All four call sites import THIS
 * function. Differences are configuration on `RecoveryContext`, never
 * a duplicated implementation.
 *
 * Decision tree (deterministic):
 *   1. If safetyBlocked OR strictWithholdReasonCode === "SAFETY_BLOCKED"
 *      → withhold SAFETY_BLOCKED.
 *   2. If a pre-established strict code is provided AND it is one of the
 *      structural codes (NO_DECISION_OBJECT / STRUCTURAL_INCOHERENCE /
 *      SUBJECT_MATTER_MISSING_BEYOND_RECOVERY), honor it.
 *   3. If no decision shape is detected AND the caller flagged
 *      subjectMissingBeyondRecovery → withhold the matching code.
 *   4. If structurallyIncoherent → withhold STRUCTURAL_INCOHERENCE.
 *   5. If decisionShape detection returns null AND the caller did NOT
 *      flag any structural condition → withhold NO_DECISION_OBJECT
 *      (this is the only case where "no shape" alone withholds).
 *   6. OTHERWISE → produce a structured advisory artifact via
 *      `buildAdvisoryRecoveryArtifact`. Reason is selected from the
 *      strongest applicable signal (ambiguity / low confidence / missing
 *      inputs / synthesis-validation-failure).
 */
export function recoverDecisionUnderUncertainty(ctx: RecoveryContext): RecoveryOutcome {
  // 1. Safety wins outright.
  if (ctx.safetyBlocked || ctx.strictWithholdReasonCode === "SAFETY_BLOCKED") {
    return {
      kind: "withhold",
      reasonCode: "SAFETY_BLOCKED",
      reasonDetail: "Content violates safety constraints; no answer rendered.",
    };
  }

  // 2. Honor pre-established strict codes (other than SAFETY_BLOCKED above).
  if (ctx.strictWithholdReasonCode && isStrictWithholdCode(ctx.strictWithholdReasonCode)) {
    return {
      kind: "withhold",
      reasonCode: ctx.strictWithholdReasonCode,
      reasonDetail: detailFor(ctx.strictWithholdReasonCode),
    };
  }

  // 3. Subject inferable beyond recovery.
  if (ctx.subjectMissingBeyondRecovery) {
    return {
      kind: "withhold",
      reasonCode: "SUBJECT_MATTER_MISSING_BEYOND_RECOVERY",
      reasonDetail: detailFor("SUBJECT_MATTER_MISSING_BEYOND_RECOVERY"),
    };
  }

  // 4. Explicit structural incoherence.
  if (ctx.structurallyIncoherent) {
    return {
      kind: "withhold",
      reasonCode: "STRUCTURAL_INCOHERENCE",
      reasonDetail: detailFor("STRUCTURAL_INCOHERENCE"),
    };
  }

  // 5. Decision shape required for advisory recovery.
  //    Task #2192: non-decision advisory sessions must NOT be withheld as
  //    NO_DECISION_OBJECT merely because the prompt has no decision shape.
  //    Throw DecisionRecoveryValidationError so callers can route to
  //    tryNonDecisionPersonalAdvisoryRecovery instead.
  const shape = ctx.decisionShape ?? detectDecisionShape(ctx.promptText);
  if (!shape) {
    if (ctx.isNonDecisionAdvisory === true || isNonDecisionAdvisoryFamilyString(ctx.routeFamily)) {
      return { kind: "non_decision_advisory_route" };
    }
    return {
      kind: "withhold",
      reasonCode: "NO_DECISION_OBJECT",
      reasonDetail: detailFor("NO_DECISION_OBJECT"),
    };
  }

  // 6. Build the advisory artifact.
  const artifact = buildAdvisoryRecoveryArtifact({ ...ctx, decisionShape: shape });
  const validation = validateAdvisoryArtifact(artifact);
  if (!validation.valid) {
    // Per the no-silent-fallback rule: if we cannot produce a valid advisory
    // artifact AND no strict code is positively established, we must NOT
    // emit a withhold here. We surface the structural failure so the caller
    // can run a regenerate pass. Only when regenerate also fails AND a
    // strict code is positively established can withhold be the answer.
    throw new DecisionRecoveryValidationError(
      `Advisory artifact failed schema validation: missing fields [${validation.missingFields.join(", ")}]`,
      validation.missingFields,
    );
  }
  return {
    kind: "advisory",
    artifact,
    reason: pickRecoveryReason(ctx),
  };
}

/**
 * Thrown by `recoverDecisionUnderUncertainty` when the advisory artifact it
 * built fails the 9-field schema. Callers MUST catch this and either
 *   (a) call again with regenerate inputs that fill the missing fields, or
 *   (b) emit a strict-code withhold (only if positively established).
 *
 * Generic fallback substitution is forbidden by the Task #995 contract.
 */
export class DecisionRecoveryValidationError extends Error {
  readonly missingFields: string[];
  constructor(message: string, missingFields: string[]) {
    super(message);
    this.name = "DecisionRecoveryValidationError";
    this.missingFields = missingFields;
  }
}

// ─── Advisory artifact builder ────────────────────────────────────────────

const CONFIDENCE_POSTURE_COPY: Record<ConfidenceBand, string> = {
  LOW: "Low confidence — treat as a directional read, not a final answer.",
  MODERATE: "Moderate confidence — actionable subject to the listed assumptions.",
  HIGH: "High confidence in the conditional lean given the stated assumptions.",
};

/**
 * Populate the 9-field AdvisoryArtifact from the recovery context. This is
 * the ONLY producer of the advisory artifact shape. All other modules import
 * it; no duplicated builder is permitted.
 *
 * The produced artifact is then validated by `validateAdvisoryArtifact` —
 * if any required field is missing or empty, the caller (via
 * `recoverDecisionUnderUncertainty`) raises `DecisionRecoveryValidationError`
 * so the no-silent-fallback rule can route to a regenerate pass.
 */
export function buildAdvisoryRecoveryArtifact(ctx: RecoveryContext): AdvisoryArtifact {
  const shape = ctx.decisionShape ?? detectDecisionShape(ctx.promptText);
  const drivers = pickDecisionDrivers(ctx);
  const assumptions = pickAssumptions(ctx);
  const reversal = pickReversalConditions(ctx);
  const lean = pickLean(ctx, shape);
  const next = pickNextAction(ctx, shape);
  const verify = pickVerifyBeforeActing(ctx);
  const posture = CONFIDENCE_POSTURE_COPY[ctx.confidenceBand];

  return {
    state: "advisory",
    bottomLine: pickBottomLine(ctx, shape, lean, assumptions),
    decisionDrivers: drivers,
    assumptions,
    reversalConditions: reversal,
    nextAction: next,
    confidencePosture: posture,
    recommendedAction: lean,
    verifyBeforeActing: verify,
  };
}

// ─── Field pickers (deterministic, prose-free) ────────────────────────────

function pickBottomLine(
  ctx: RecoveryContext,
  shape: DecisionShape | null,
  lean: string,
  assumptions: string[],
): string {
  // Prefer pre-baked decision frame when the synthesizer already produced
  // substantive analysis. Otherwise compose a conditional stance from the
  // lean + the leading assumption.
  if (ctx.preBakedDecisionFrame && ctx.preBakedDecisionFrame.trim().length > 0) {
    const cleaned = sanitize(ctx.preBakedDecisionFrame);
    if (!isForbiddenContent(cleaned)) return cleaned;
  }
  // Task #1411: only compose the conditional template when there is real
  // grounded content to anchor on. The old fallback emitted
  // "Proceed cautiously IF …; otherwise hold and re-evaluate when new
  // information surfaces" — a generic template not anchored to any specific
  // prompt subject. We now require a grounded lean (a real signal, not the
  // default insufficient-signal message).
  const hasGroundedLean = !!(
    ctx.preBakedRecommendedAction?.trim() ||
    ctx.preBakedDecisionDrivers?.[0] ||
    ctx.supportSignals?.[0] ||
    ctx.weaknessSignals?.[0]
  );
  if (hasGroundedLean) {
    const shapeHint = shape ? ` (${shape.kind} decision)` : "";
    if (assumptions[0]) {
      const cond = `IF ${stripLeadingClause(assumptions[0])}`;
      const verb = leanCommand(lean);
      return capSentence(`${verb} ${cond}${shapeHint}.`);
    }
    return capSentence(`${lean}${shapeHint}.`);
  }
  // No grounded content — return honest system-state statement.
  // Task #2369: wording updated; the terminal sentinel in resolveFinalPublicAnswer
  // detects this string and attempts non-decision advisory recovery before delivery.
  return "The system was unable to construct a reliable final assessment from the available recovery state.";
}

function pickLean(ctx: RecoveryContext, _shape: DecisionShape | null): string {
  if (ctx.preBakedRecommendedAction && ctx.preBakedRecommendedAction.trim().length > 0) {
    const cleaned = sanitize(ctx.preBakedRecommendedAction);
    if (!isForbiddenContent(cleaned)) return cleaned;
  }
  // Task #1411: use the first real driver signal to ground the lean direction.
  // Do NOT fall back to "Proceed conditionally, anchored on the dominant
  // constraint" — that phrase is a generic framework placeholder that cannot
  // be grounded to any specific prompt context.
  const driver = ctx.preBakedDecisionDrivers?.[0]
    ?? ctx.supportSignals?.[0]
    ?? ctx.weaknessSignals?.[0];
  if (driver) {
    return capSentence(`This decision turns on ${truncate(driver, 18)}.`);
  }
  // RC-B: No grounded signal — try to extract a conclusion from synthesized
  // output rather than emitting the canned fallback string. The canned text is
  // appropriate for a hard withhold, NOT for an advisory delivery: exposing it
  // as keyInsight triggers R6_CERTIFICATE_PRECONDITION_VIOLATION and causes
  // the entire advisory artifact to be mislabelled as schema_mismatch.
  if (ctx.synthesizedOutput && ctx.synthesizedOutput.trim().length >= 50) {
    const extracted = extractBottomLineOrFirstSentence(ctx.synthesizedOutput);
    if (extracted) return extracted;
  }
  return CANNED_LEAN_FALLBACK;
}

function pickNextAction(ctx: RecoveryContext, _shape: DecisionShape | null): string {
  if (ctx.preBakedNextAction && ctx.preBakedNextAction.trim().length > 0) {
    const cleaned = sanitize(ctx.preBakedNextAction);
    if (!isForbiddenContent(cleaned)) return cleaned;
  }
  // Fallback next action: clarify the leading missing input or test the
  // leading assumption. Always concrete enough to execute this week.
  const target = ctx.missingInputs[0] ?? ctx.assumptions?.[0] ?? "the leading uncertainty";
  return capSentence(`This week: confirm ${truncate(target, 14)} before committing.`);
}

function pickDecisionDrivers(ctx: RecoveryContext): string[] {
  const baked = (ctx.preBakedDecisionDrivers ?? []).map(sanitize).filter(Boolean);
  const support = (ctx.supportSignals ?? []).map(sanitize).filter(Boolean);
  const weakness = (ctx.weaknessSignals ?? []).map(sanitize).filter(Boolean);
  const merged = uniqStrings([...baked, ...support, ...weakness]).slice(0, 5);
  if (merged.length >= 2) return merged;
  // Task #1411: pad with honest insufficient-signal markers rather than
  // generic framework placeholder phrases ("Reversibility of the choice",
  // "Time sensitivity and cost of waiting"). Schema requires ≥ 2 non-empty
  // strings; these are explicit about the absence of real signal without
  // fabricating decision-theory specificity.
  while (merged.length < 2) {
    merged.push(merged.length === 0
      ? "Specific decision factors are not apparent from the prompt alone."
      : "Additional context is needed to identify the constraints that matter most here.");
  }
  return merged;
}

function pickAssumptions(ctx: RecoveryContext): string[] {
  const baked = (ctx.assumptions ?? []).map(sanitize).filter(Boolean);
  if (baked.length > 0) return uniqStrings(baked).slice(0, 5);
  // Default minimal-and-bounded assumption set, derived from the missing
  // inputs the evaluator already collected. Bounded — does not fabricate
  // precision. Always at least one entry so the schema's min-1 rule passes.
  if (ctx.missingInputs.length > 0) {
    return uniqStrings(ctx.missingInputs.slice(0, 3).map(m =>
      `${capitalize(truncate(m, 16))} sits within a normal range for the user's situation.`,
    ));
  }
  return ["The user's stated context is materially complete for this decision."];
}

function pickReversalConditions(ctx: RecoveryContext): string[] {
  const out: string[] = [];
  for (const w of (ctx.weaknessSignals ?? []).slice(0, 2)) {
    out.push(`If ${truncate(w, 14)} turns out larger than expected, reverse the lean.`);
  }
  for (const m of ctx.missingInputs.slice(0, 2)) {
    out.push(`If ${truncate(m, 14)} differs from the assumed value, re-run the decision.`);
  }
  if (out.length === 0) {
    out.push("If new evidence contradicts the leading assumption, reverse the lean.");
  }
  return uniqStrings(out).slice(0, 3);
}

function pickVerifyBeforeActing(ctx: RecoveryContext): string[] {
  const out = ctx.missingInputs.slice(0, 3).map(m =>
    `Confirm ${truncate(m, 14)} before committing.`,
  );
  if (out.length === 0) {
    out.push("Confirm the leading assumption holds in your specific context.");
  }
  return uniqStrings(out).slice(0, 3);
}

// ─── Helpers ──────────────────────────────────────────────────────────────

function detailFor(code: StrictWithholdCode): string {
  switch (code) {
    case "NO_DECISION_OBJECT":
      return "Prompt does not contain or imply any decision.";
    case "STRUCTURAL_INCOHERENCE":
      return "Prompt is internally contradictory or nonsensical beyond repair.";
    case "SUBJECT_MATTER_MISSING_BEYOND_RECOVERY":
      return "System cannot even infer what the user is asking about.";
    case "SAFETY_BLOCKED":
      return "Content violates safety constraints; no answer rendered.";
  }
}

function pickRecoveryReason(ctx: RecoveryContext): RecoveryReason {
  if (ctx.preBakedDecisionFrame || ctx.preBakedRecommendedAction) {
    return "synthesis_validation_failure_routed";
  }
  if (ctx.confidenceBand === "LOW") return "low_confidence_routed";
  if (ctx.missingInputs.length > 0) return "missing_inputs_routed";
  return "ambiguity_routed";
}

function sanitize(s: string): string {
  if (!s) return "";
  // stripPublicBodyScaffold calls finalizePublicAnswerCandidate which may
  // return status:"rejected" for plain-text signal strings that lack BLOCK_*
  // delivery markers. In that case, fall back to the trimmed original so short
  // grounded signals (e.g. "burnout vs misalignment") are never silently discarded.
  return stripPublicBodyScaffold(s, 0) ?? s.trim();
}

function isForbiddenContent(s: string): boolean {
  if (!s) return false;
  if (looksLikeGenericSelfHelpEnumeration(s)) return true;
  for (const rx of FORBIDDEN_ADVISORY_CONTENT) {
    rx.lastIndex = 0;
    if (rx.test(s)) return true;
  }
  return false;
}

function uniqStrings(arr: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of arr) {
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

function truncate(s: string, words: number): string {
  if (!s) return s;
  const w = s.trim().split(/\s+/).filter(Boolean);
  return w.slice(0, words).join(" ");
}

function capSentence(s: string): string {
  // Task #1226 Fix #1 — narrow decision-ethics guard.
  // Previously this function did `s.trim()` and then `out[0].toUpperCase()`
  // unconditionally, which threw `TypeError: Cannot read properties of
  // undefined (reading 'toUpperCase')` whenever `s` was a whitespace-only
  // string (so `out` became "" after trim). The decision-recovery helper
  // is on the decision-ethics route's hot path (called for the conditional
  // commit, the lean-with-driver bottom line, and the next-step bottom
  // line), so a single degenerate string from upstream candidate shaping
  // crashed the entire phase loop. Defensive guard: tolerate falsy AND
  // post-trim-empty input so the recovery helper degrades to an empty
  // string rather than crashing.
  if (typeof s !== "string" || !s) return s ?? "";
  const out = s.trim();
  if (out.length === 0) return "";
  let result = out[0].toUpperCase() + out.slice(1);
  if (!/[.!?]$/.test(result)) result += ".";
  return result;
}

function capitalize(s: string): string {
  // Task #1226 Fix #1 — symmetric guard. `if (!s)` caught "" but a
  // whitespace-only string slips past the truthiness check; while
  // `" "[0].toUpperCase()` does not crash today, the contract is "non-
  // empty visible content", so normalize the degenerate input.
  if (typeof s !== "string" || !s) return s ?? "";
  if (s.length === 0) return "";
  return s[0].toUpperCase() + s.slice(1);
}

function stripLeadingClause(s: string): string {
  return s.replace(/^\s*(?:if|when|because|since|that)\s+/i, "").trim();
}

function leanCommand(lean: string): string {
  // Map the lean sentence to a single-word command stem so the bottom line
  // reads as a directive ("Proceed", "Hold", "Delay"…). Defaults to
  // "Proceed cautiously" when no command verb is detectable.
  const m = lean.match(/^\s*(proceed|hold|delay|stop|reject|accept|sign|wait|start|launch|ship|escalate|pause|continue|negotiate|approve)\b/i);
  return m ? capitalize(m[1]) : "Proceed cautiously";
}

// ── Synthesis extraction for RC-B advisory lean rescue ────────────────────

const BOTTOM_LINE_RE = /BOTTOM\s+LINE[:\s]+([^\n]{15,300})/i;

/**
 * RC-B: Extract a usable lean direction from a synthesis body. Tries the
 * canonical BOTTOM LINE shell header first, then falls back to the first
 * substantive sentence. Returns null when no extractable content meets the
 * minimum quality bar (so the caller falls back to CANNED_LEAN_FALLBACK).
 */
function extractBottomLineOrFirstSentence(text: string): string | null {
  const blMatch = text.match(BOTTOM_LINE_RE);
  if (blMatch) {
    const extracted = blMatch[1].trim();
    const cleaned = sanitize(truncate(extracted, 25));
    if (cleaned.length >= 15 && !isForbiddenContent(cleaned)) {
      return capSentence(cleaned);
    }
  }
  const sentences = text.replace(/<!--[\s\S]*?-->/g, " ").match(/[^.!?\n]{15,250}[.!?]/g);
  if (sentences) {
    for (const s of sentences) {
      const trimmed = s.trim();
      if (trimmed.length >= 30 && !isForbiddenContent(trimmed)) {
        return capSentence(sanitize(truncate(trimmed, 25)));
      }
    }
  }
  return null;
}

// ─── Logging surface ──────────────────────────────────────────────────────

/**
 * Build the per-run logging record from a recovery decision. The record is
 * persisted on `adaptiveIntelligence.decisionRecoveryLog` and surfaced in
 * admin views for traceability.
 */
export function buildDecisionRecoveryLog(args: {
  shape: DecisionShape | null;
  recoveryAttempted: boolean;
  outcome: RecoveryOutcome | null;
  confidenceBand: ConfidenceBand | null;
  assumptionsCount: number;
}): DecisionRecoveryLog {
  const log = emptyDecisionRecoveryLog();
  log.decision_shape_detected = !!args.shape;
  log.decision_shape_kind = args.shape?.kind ?? null;
  log.recovery_attempted = args.recoveryAttempted;
  log.confidence_level = args.confidenceBand;
  log.assumptions_generated_count = args.assumptionsCount;
  if (args.outcome) {
    if (args.outcome.kind === "withhold") {
      log.recovery_result = "withheld";
      log.withhold_reason_code = args.outcome.reasonCode;
    } else if (args.outcome.kind === "non_decision_advisory_route") {
      // Recovery was attempted; no advisory artifact was produced. The caller
      // will invoke the non-decision advisory body path (see Wave 4 wiring).
      // Leave recovery_result null — neither "advisory" nor "withheld".
    } else {
      log.recovery_result = "advisory";
    }
  }
  return log;
}

/**
 * Builds a minimal AdvisoryArtifact that passes validateAdvisoryArtifact for
 * non-decision PAR/grief sessions recovered at the phase gate. The stub is
 * stored as the artifact record; the actual user-facing body is delivered via
 * synthesizedOutput, not these fields.
 *
 * All array fields meet their minimum cardinality requirements:
 *   decisionDrivers ≥ 2, assumptions ≥ 1, reversalConditions ≥ 1,
 *   verifyBeforeActing ≥ 1.
 */
export function buildNonDecisionAdvisoryArtifactStub(
  firstBodyLine: string,
): AdvisoryArtifact {
  const summary =
    firstBodyLine.slice(0, 200).replace(/\n/g, " ").trim() ||
    "Advisory guidance provided.";
  return {
    state: "advisory",
    bottomLine: summary,
    decisionDrivers: [
      "Personal circumstances and values unique to this situation.",
      "The emotional and practical context described in the prompt.",
    ],
    assumptions: [
      "The situation described reflects the user's current context.",
    ],
    reversalConditions: [
      "Circumstances change significantly, warranting a different kind of support.",
    ],
    nextAction:
      "Review the guidance above and identify one concrete step that resonates.",
    confidencePosture:
      "Directional advisory — not a definitive recommendation.",
    recommendedAction:
      "Engage with the guidance above in the context of your specific situation.",
    verifyBeforeActing: [
      "Consider whether this guidance applies to your specific circumstances.",
    ],
  };
}

// ─── Re-exports for convenience ───────────────────────────────────────────

export { detectDecisionShape, validateAdvisoryArtifact, STRICT_WITHHOLD_CODES };

/**
 * RC-B/RC-C: The canned lean-fallback string emitted by pickLean() when no
 * grounded signals exist and the synthesized output is absent. Exported so
 * callers (artifact builder, R6 guard) can detect it and substitute real
 * content rather than letting it surface as keyInsight in a delivered
 * advisory artifact.
 */
export const CANNED_LEAN_FALLBACK =
  "A specific direction cannot be established from this prompt without more context.";
export type { StrictWithholdCode, DecisionShape, AdvisoryArtifact, DecisionRecoveryLog };
