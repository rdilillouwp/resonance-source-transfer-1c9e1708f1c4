import type { TerminalState } from "@shared/terminal-state";

/**
 * Task #602: Report State Model + Truth Rules
 *
 * Three strictly separate concepts:
 *
 * 1. deliveryState — Was an answer produced and rendered?
 *    Values: "delivered" | "withheld" | "missing" | "partial" | "failed_structural"
 *    Source: session.outputStatus (after normalizeOutputStatus() backward-compat adapter)
 *    Note: "certified" stored in legacy sessions is treated as "delivered" by the adapter.
 *
 * 2. answerQuality — Did the output pass the route-specific quality gate?
 *    Values: "pass" | "provisional" | "fail"
 *    Source: adaptiveIntelligence.qualityGate.passed → route QG → integrityScore fallback
 *
 * 3. certificationStatus — Is the output approved under certification rules?
 *    Values: "certified" | "uncertified"
 *    Source: derived from deliveryState + answerQuality + session status
 *
 * The five report fields exposed on the session status response:
 *    runStatus          — was the engine execution completed?
 *    structuralIntegrity — did the output pass structural/finalization checks?
 *    answerQuality       — did the output pass the route-specific quality gate?
 *    certificationStatus — is the output certified?
 *    releaseStatus       — is the output safe to act on?
 *
 * Backward-compatibility fallback derivation rules:
 *    runStatus:          always derivable from session.status
 *    structuralIntegrity: integrityScore >= 90 → pass, >= 70 → degraded, else fail
 *    answerQuality:      ai.qualityGate.passed first → route QG → integrityScore >= 70
 *    certificationStatus: current getCertificationTier logic + truth rules
 *    releaseStatus:      released for completed unless answerQuality=fail; withheld if delivery failed
 */

/** The delivery state: was an answer produced and rendered? */
export type DeliveryState =
  | "delivered"
  | "withheld"
  | "missing"
  | "partial"
  | "failed_structural";

/** Answer quality: did the output pass the route-specific quality gate? */
export type AnswerQuality = "pass" | "provisional" | "fail";

/** Certification status: is the output approved under certification rules? */
export type CertificationStatus = "certified" | "uncertified";

/** Run status: did the engine execution finish? */
export type RunStatus = "completed" | "running" | "failed" | "hardlocked" | "pending";

/** Release status: is the output safe to act on? */
export type ReleaseStatus = "released" | "withheld" | "advisory_only";

/** The five separated report fields exposed in every session status response */
export interface ReportStateFields {
  runStatus: RunStatus;
  structuralIntegrity: "pass" | "degraded" | "fail";
  answerQuality: AnswerQuality;
  /**
   * Task #1698 — Public answer quality: derived from the actual content of the
   * synthesized output shown to users, NOT from internal execution mechanics.
   *
   * Recoverable internal mechanics (retries, phase failures that self-healed,
   * sharpening modifications, serializer repairs) do NOT degrade this field.
   * Only genuine output quality failures do: absent output, empty output,
   * known fallback/error response text, or hardlocked sessions without content.
   *
   * When synthesizedOutput is not available at computation time, falls back to answerQuality.
   */
  publicAnswerQuality: AnswerQuality;
  certificationStatus: CertificationStatus;
  releaseStatus: ReleaseStatus;
}

/**
 * Backward-compat adapter: normalize outputStatus from DB.
 * Old sessions stored with outputStatus = "certified" must be treated as "delivered".
 * This is the single centralized read-path adapter — not scattered across individual checks.
 *
 * DEVELOPER NOTE: ALL reads of `session.outputStatus` from DB must pass through this function.
 * Do NOT do direct comparisons like `session.outputStatus === "certified"` without normalizing first.
 * Canonical delivery vocabulary: "delivered" | "withheld" | "missing" | "partial" | "failed_structural"
 */
export function normalizeOutputStatus(
  rawOutputStatus: string | null | undefined,
): DeliveryState | null {
  if (!rawOutputStatus) return null;
  if (rawOutputStatus === "certified") return "delivered";
  if (
    rawOutputStatus === "delivered" ||
    rawOutputStatus === "withheld" ||
    rawOutputStatus === "missing" ||
    rawOutputStatus === "partial" ||
    rawOutputStatus === "failed_structural"
  ) {
    return rawOutputStatus as DeliveryState;
  }
  if (rawOutputStatus === "degraded") return "partial";
  if (rawOutputStatus === "failed") return "failed_structural";
  return "missing";
}

/**
 * Derive the three-tier answerQuality from available session data.
 * Priority: adaptiveIntelligence.qualityGate.passed → route QG result → integrityScore fallback.
 */
export function deriveAnswerQuality(
  adaptiveIntelligence: Record<string, unknown> | null | undefined,
  integrityScore: number,
): AnswerQuality {
  const ai = adaptiveIntelligence || {};

  // Tier 1: route-specific quality gate stored explicitly
  const qg = ai.qualityGate as Record<string, unknown> | undefined;
  if (qg && typeof qg.passed === "boolean") {
    return qg.passed ? "pass" : "fail";
  }

  // Tier 2: check ethics contract validation result
  const ethicsContract = ai.ethicsContractValidation as Record<string, unknown> | undefined;
  if (ethicsContract && typeof ethicsContract.valid === "boolean") {
    if (!ethicsContract.valid) return "fail";
  }

  // Tier 3: legacy qualityGatePassed field
  if (typeof ai.qualityGatePassed === "boolean") {
    if (!ai.qualityGatePassed) return "provisional";
    return "pass";
  }

  // Tier 4: integrityScore fallback for old sessions
  if (integrityScore >= 70) return "pass";
  if (integrityScore >= 50) return "provisional";
  return "fail";
}

// ── Task #1698 — Known failure message patterns ────────────────────────────────────────────────
// These patterns match known fallback/error messages that should result in "fail" public quality.
// They indicate the engine could not produce a real answer and returned a system-level message.
const PUBLIC_FAILURE_MESSAGE_PATTERNS = [
  /we couldn't produce a verified decision/i,
  /we couldn't produce a verified answer/i,
  /try resubmitting with more specific details/i,
  /this question requires factual verification we can't complete/i,
  /we couldn't complete this analysis/i,
  /this analysis was halted/i,
  /this question could not be safely answered/i,
];

/**
 * Task #1698 — Derive public answer quality from the actual synthesized output content.
 *
 * This evaluates what the user actually SEES, not whether internal mechanics succeeded.
 * Recoverable internal failures (retries, sharpening modifications, serializer repairs,
 * phase self-healing) do NOT affect this score — only output content quality does.
 *
 * Rules:
 *   - "fail"        : output absent/empty, output length < 50 chars, or output matches
 *                     a known failure/fallback message pattern
 *   - "provisional" : output present but short (< 300 chars), or contains advisory markers
 *   - "pass"        : output present, ≥ 300 chars, no failure pattern match
 *
 * When synthesizedOutput is undefined (backward compat), falls back to answerQuality.
 */
export function derivePublicAnswerQuality(
  synthesizedOutput: string | null | undefined,
  fallbackAnswerQuality?: AnswerQuality,
): AnswerQuality {
  // No output available at computation time — fall back to the internal answerQuality
  if (synthesizedOutput === undefined) {
    return fallbackAnswerQuality ?? "provisional";
  }

  // Null or empty output → genuine quality failure
  if (!synthesizedOutput || synthesizedOutput.trim().length === 0) {
    return "fail";
  }

  const trimmed = synthesizedOutput.trim();

  // Very short output → effectively absent
  if (trimmed.length < 50) {
    return "fail";
  }

  // Known failure/fallback message → genuine quality failure
  if (PUBLIC_FAILURE_MESSAGE_PATTERNS.some(p => p.test(trimmed))) {
    return "fail";
  }

  // Output present but short — provisional
  if (trimmed.length < 300) {
    return "provisional";
  }

  // Substantial output with no failure markers → pass
  return "pass";
}

/**
 * Compute the five separated report state fields.
 * Enforces cross-field truth rules before returning (enforceReportTruth).
 *
 * @param sessionStatus  - raw session.status from DB
 * @param finalStatus    - raw session.finalStatus from DB (may be null for old sessions)
 * @param outputStatus   - raw session.outputStatus from DB (may be "certified" for old sessions)
 * @param integrityScore - computed integrity score (0–100)
 * @param adaptiveIntelligence - session adaptiveIntelligence JSON
 * @param synthesizedOutput  - (task #1698) the actual public output shown to users;
 *   when provided, publicAnswerQuality is derived from output content rather than
 *   internal mechanics. Omit for backward compat (falls back to answerQuality).
 */
export function computeReportState(
  sessionStatus: string,
  finalStatus: string | null | undefined,
  outputStatus: string | null | undefined,
  integrityScore: number,
  adaptiveIntelligence: Record<string, unknown> | null | undefined,
  synthesizedOutput?: string | null,
): ReportStateFields {
  // ── runStatus ─────────────────────────────────────────────────────────────
  // Maps DB session.status values to the canonical five RunStatus values.
  // Includes all live terminal states and backward-compat legacy statuses.
  let runStatus: RunStatus;
  if (
    sessionStatus === "completed" ||
    sessionStatus === "completed_with_errors" ||   // legacy: partial completion that upgraded or was kept
    sessionStatus === "hardlocked_reviewable" ||   // hard-locked but analyst can review output
    sessionStatus === "knowledge_gap" ||           // decision deferred but run finished
    sessionStatus === "degraded"                   // completed but with structural degradation
  ) {
    runStatus = "completed";
  } else if (sessionStatus === "hardlocked") {
    runStatus = "hardlocked";
  } else if (sessionStatus === "failed") {
    runStatus = "failed";
  } else if (
    sessionStatus === "running" ||
    sessionStatus === "in_progress" ||             // legacy alias for running
    sessionStatus === "finalizing"                 // transitioning to completed; treat as running for display
  ) {
    runStatus = "running";
  } else {
    // "pending", unknown, or any future transitional state not yet mapped
    runStatus = "pending";
  }

  // ── structuralIntegrity ────────────────────────────────────────────────────
  // Derived from finalStatus when present; otherwise falls back to integrityScore thresholds.
  //
  // IMPORTANT: Only finalStatus carries structural verdict semantics. sessionStatus ("completed",
  // "running", etc.) describes execution state, NOT structural quality. Do NOT fall back to
  // sessionStatus here — that would unconditionally mark all "completed" sessions as pass,
  // bypassing the score-based threshold and inflating trust for legacy sessions.
  let structuralIntegrity: "pass" | "degraded" | "fail";
  if (finalStatus === "certified" || finalStatus === "completed_successfully") {
    // Explicitly certified by the finalization gate
    structuralIntegrity = "pass";
  } else if (finalStatus === "degraded") {
    // Finalization gate determined output was structurally degraded
    structuralIntegrity = "degraded";
  } else if (finalStatus === "failed" || finalStatus === "hardlocked") {
    // Finalization gate determined structural failure
    structuralIntegrity = "fail";
  } else {
    // No finalStatus present (legacy sessions) or unknown final verdict:
    // use integrityScore thresholds as the structural integrity proxy.
    // Thresholds: >=90 pass, >=70 degraded, else fail
    if (integrityScore >= 90) structuralIntegrity = "pass";
    else if (integrityScore >= 70) structuralIntegrity = "degraded";
    else structuralIntegrity = "fail";
  }

  // ── answerQuality ─────────────────────────────────────────────────────────
  const answerQuality = deriveAnswerQuality(adaptiveIntelligence, integrityScore);

  // ── deliveryState (internal — used to derive certificationStatus + releaseStatus) ─────
  const deliveryState = normalizeOutputStatus(outputStatus);

  // ── certificationStatus ───────────────────────────────────────────────────
  // Certification requires: completed run, successful delivery, passing quality, and non-failed structure.
  //
  // Backward-compat fallback: When finalStatus is absent (legacy sessions), certificationStatus
  // follows getCertificationTier() behavior: integrityScore >= 75 + quality not failing → certified.
  // This preserves prior certification decisions for old sessions that had no structural verdict field.
  // Only apply the strict `structuralIntegrity === "pass"` gate when finalStatus is explicitly set,
  // meaning the finalization gate has run and produced a definitive structural verdict.
  let certificationStatus: CertificationStatus;
  const isDelivered = deliveryState === "delivered" || deliveryState === null;
  const hasFinalVerdict = finalStatus !== null && finalStatus !== undefined;

  if (!hasFinalVerdict) {
    // Legacy session: no finalization-gate structural verdict; use getCertificationTier()-compatible logic
    // getCertificationTier: score >= 75 + quality not failed → certified
    if (
      runStatus === "completed" &&
      isDelivered &&
      answerQuality === "pass" &&
      integrityScore >= 75
    ) {
      certificationStatus = "certified";
    } else {
      certificationStatus = "uncertified";
    }
  } else {
    // Modern session: finalization gate ran and produced finalStatus. Apply strict structural gate.
    if (
      runStatus === "completed" &&
      isDelivered &&
      answerQuality === "pass" &&
      structuralIntegrity === "pass"
    ) {
      certificationStatus = "certified";
    } else {
      certificationStatus = "uncertified";
    }
  }

  // ── releaseStatus ─────────────────────────────────────────────────────────
  // A "delivery failure" is any state where the answer was not fully produced:
  //   failed_structural — execution crashed during output production
  //   missing           — completed session but no output was written
  //   withheld          — output was explicitly withheld by the gate
  //   partial           — output was produced but incomplete
  // Rule: delivery failure → withheld (overrides quality gate direction)
  // Rule: quality fail + delivery success → advisory_only
  const isDeliveryFailure = (
    deliveryState === "failed_structural" ||
    deliveryState === "missing" ||
    deliveryState === "withheld" ||
    deliveryState === "partial" ||
    structuralIntegrity === "fail"
  );

  let releaseStatus: ReleaseStatus;
  if (runStatus !== "completed" && runStatus !== "hardlocked") {
    // Non-terminal runs: output is not available for release regardless of any other signals
    releaseStatus = "withheld";
  } else if (isDeliveryFailure) {
    // Delivery or structural failure → always withheld (overrides quality)
    releaseStatus = "withheld";
  } else if (answerQuality === "fail") {
    // quality fail + delivery success → advisory_only (do NOT rely on output without expert review)
    releaseStatus = "advisory_only";
  } else {
    // For completed sessions with successful delivery and passing quality,
    // default to "released" per task spec ("released for completed unless quality=fail").
    // Certification tier (certified vs provisional) informs the release label,
    // but both certified and uncertified-but-passing sessions default to released.
    releaseStatus = "released";
  }

  // ── publicAnswerQuality (task #1698) ──────────────────────────────────────
  // Derived from actual output content when synthesizedOutput is provided.
  // When not provided (backward compat), falls back to answerQuality so the field
  // is always present and never undefined.
  const publicAnswerQuality = derivePublicAnswerQuality(synthesizedOutput, answerQuality);

  const fields: ReportStateFields = {
    runStatus,
    structuralIntegrity,
    answerQuality,
    publicAnswerQuality,
    certificationStatus,
    releaseStatus,
  };

  return enforceReportTruth(fields);
}

/**
 * enforceReportTruth: cross-field truth rules applied at serialization time.
 *
 * Rules (cannot be overridden by caller):
 *   (a) if answerQuality = fail  → certificationStatus = uncertified
 *   (b) if answerQuality = fail  → releaseStatus = advisory_only
 *       (unless delivery failed, in which case withheld)
 *   (c) if structuralIntegrity = fail → releaseStatus = withheld
 *   (d) runStatus = completed is allowed regardless of quality
 *   (e) [used in verdict label] if answerQuality = fail, verdictLabel must not contain "VALIDATED"
 *       (enforced in deriveVerdictLabel below, not here)
 *
 * Withheld-state rules (Task #607):
 *   (f) if releaseStatus = withheld → certificationStatus = uncertified
 *   (g) if releaseStatus = withheld → answerQuality may not be pass
 *       (any pass answerQuality is downgraded to provisional when releaseStatus = withheld)
 *   (h) if releaseStatus = withheld → verdict may not imply successful analysis delivery
 *       (enforced in deriveVerdictLabel)
 */
export function enforceReportTruth(fields: ReportStateFields): ReportStateFields {
  let { runStatus, structuralIntegrity, answerQuality, publicAnswerQuality, certificationStatus, releaseStatus } = fields;

  // Rule (a): fail quality → always uncertified
  if (answerQuality === "fail") {
    certificationStatus = "uncertified";
  }

  // Rule (c): structural failure → withheld (overrides everything)
  if (structuralIntegrity === "fail") {
    releaseStatus = "withheld";
  } else if (answerQuality === "fail") {
    // Rule (b): fail quality → advisory_only (unless already withheld)
    if (releaseStatus !== "withheld") {
      releaseStatus = "advisory_only";
    }
  }

  // Withheld-state rules (Task #607):
  // Rule (f): withheld → certificationStatus must be uncertified
  if (releaseStatus === "withheld") {
    certificationStatus = "uncertified";
  }

  // Rule (g): withheld → answerQuality may not be pass (downgrade to provisional)
  if (releaseStatus === "withheld" && answerQuality === "pass") {
    answerQuality = "provisional";
  }

  // Task #1698 — publicAnswerQuality withheld-state rule:
  // Same as rule (g): if output is withheld, publicAnswerQuality may not be "pass".
  // This prevents showing a "pass" public quality badge when the session is withheld.
  if (!publicAnswerQuality) {
    publicAnswerQuality = answerQuality;
  }
  if (releaseStatus === "withheld" && publicAnswerQuality === "pass") {
    publicAnswerQuality = "provisional";
  }

  return { runStatus, structuralIntegrity, answerQuality, publicAnswerQuality, certificationStatus, releaseStatus };
}

/**
 * deriveVerdictLabel: returns a human-readable verdict string consistent with report state.
 * Rule (e): "VALIDATED" must not appear when answerQuality is failing.
 * Rule (h): if releaseStatus = withheld, verdict may not imply successful analysis delivery.
 */
export function deriveVerdictLabel(
  reportState: ReportStateFields,
  existingVerdictLabel: string | null | undefined,
): string {
  const { runStatus, answerQuality, structuralIntegrity, certificationStatus, releaseStatus } = reportState;

  // Rule (h): withheld release — verdict must not imply successful delivery
  if (releaseStatus === "withheld") {
    return "WITHHELD — ANALYSIS COULD NOT BE COMPLETED SAFELY";
  }

  // If answerQuality failed — override any "VALIDATED" label
  if (answerQuality === "fail") {
    if (structuralIntegrity === "fail" || runStatus === "failed") {
      return "STRUCTURAL FAILURE — QUALITY GATE NOT MET";
    }
    return "STRUCTURALLY COMPLETE — QUALITY GATE FAILED";
  }

  if (answerQuality === "provisional") {
    return "PROVISIONAL — QUALITY GATE PARTIAL";
  }

  // Quality passed — use existing label but ensure "VALIDATED" reads correctly
  if (certificationStatus === "certified" && existingVerdictLabel) {
    // Strip the "AUTO-CORRECTED" qualifier if the existing label reads "VALIDATED — AUTO-CORRECTED"
    // That is a legitimate label — leave it as-is
    return existingVerdictLabel;
  }

  if (certificationStatus === "certified") {
    return "VALIDATED — DEEP ANALYSIS";
  }

  return existingVerdictLabel || "ANALYSIS COMPLETE";
}

// ── Task #746: Plain-language certification depth ───────────────────────────
//
// Surfaces whether deeper cognition checks (consequence simulation, adversarial
// review) actually ran on this session, so users can distinguish a "fully
// certified" answer from one that was delivered while those layers were
// legitimately deferred (e.g. lightweight cognitive tier, advisory-only on
// non-deep route families). User-facing copy intentionally avoids protocol
// jargon ("Layer 3", "L4 hard mode", etc.) per task spec.

export type CertificationDepth = "full" | "preliminary" | "none";

export interface CertificationStatusDescriptor {
  /** Coarse bucket for downstream styling. */
  depth: CertificationDepth;
  /** Short plain-language label, e.g. "Fully certified" / "Preliminary — adversarial review pending". */
  label: string;
  /** One-sentence detail suitable for a tooltip / secondary line. */
  detail: string;
  /** Plain-language names of deeper checks that did not run on this session. */
  pendingChecks: string[];
}

/**
 * Read-time backfill for sessions that pre-date the
 * `cognitiveTrustAssessment.fourLayerEnforcement` writer (or that ran on a
 * cognitive path which never populated it).
 *
 * Inputs the session's full adaptiveIntelligence record and returns inferred
 * coverage of the deeper checks (consequence simulation, adversarial hard
 * mode). Returns `null` when the session carries no cognitive signal at all
 * — in that case the caller preserves prior "fully certified" trust to keep
 * historical labels stable.
 *
 * Inference rules:
 *   - Bypass / lightweight cognitive tier: deeper checks are intentionally
 *     not produced on these tiers, so their absence is not a deferral. We
 *     report both as "passed" → "Fully certified".
 *   - Standard / full tier: derive from the actual artifacts on the session
 *     using the same predicates the live writer uses (see phase-controller
 *     fourLayerEnforcement). Missing or failed artifacts surface as the
 *     same "Preliminary" status the live derivation would produce.
 */
function inferLegacyFourLayerCoverage(
  ai: Record<string, unknown>,
): { consequencePassed: boolean; adversarialPassed: boolean } | null {
  const cognitiveModeling = ai.cognitiveModelingResult as Record<string, unknown> | undefined;
  // Fallback: some legacy shapes nested cognitive artifacts directly under
  // adaptiveIntelligence rather than under cognitiveModelingResult.
  const consequenceArtifact = (cognitiveModeling?.consequenceSimulation
    ?? ai.consequenceSimulation) as Record<string, unknown> | undefined;
  const adversarialArtifact = (cognitiveModeling?.adversarialChallenge
    ?? ai.adversarialChallenge) as Record<string, unknown> | undefined;
  const cognitiveTier = (cognitiveModeling?.cognitiveTier
    ?? ai.cognitiveTier) as string | undefined;

  // No cognitive signal of any kind — caller preserves prior trust.
  if (!cognitiveTier && !consequenceArtifact && !adversarialArtifact) {
    return null;
  }

  // Tiers that legitimately do not run deeper checks.
  if (cognitiveTier === "bypass" || cognitiveTier === "lightweight") {
    return { consequencePassed: true, adversarialPassed: true };
  }

  // Standard / full tier (or unknown tier with cognitive artifacts present):
  // mirror the live fourLayerEnforcement predicates exactly.
  const consequencePassed = consequenceArtifact
    ? (consequenceArtifact as { status?: string }).status === "complete"
    : false;

  let adversarialPassed = false;
  if (adversarialArtifact) {
    const adv = adversarialArtifact as {
      survivesChallenge?: boolean;
      multiAngleResult?: {
        forbids_single_selection?: boolean;
        all_attack_types_present?: boolean;
        attacks?: Array<{ attack_type?: string; credible?: boolean; resolved?: boolean }>;
      };
    };
    const survives = adv.survivesChallenge === true;
    const allPresent = adv.multiAngleResult?.all_attack_types_present === true;
    const notForbidden = adv.multiAngleResult?.forbids_single_selection !== true;
    let credibleTypeCountOk = false;
    if (adv.multiAngleResult?.attacks) {
      const credibleTypes = new Set(
        adv.multiAngleResult.attacks
          .filter(a => a.credible === true || a.resolved === true)
          .map(a => a.attack_type)
          .filter((t): t is string => typeof t === "string"),
      );
      credibleTypeCountOk = credibleTypes.size >= 4;
    }
    adversarialPassed = survives && allPresent && notForbidden && credibleTypeCountOk;
  }

  return { consequencePassed, adversarialPassed };
}

/**
 * Derive a plain-language certification status descriptor from the canonical
 * report state plus the session's adaptiveIntelligence record. Reads the
 * `cognitiveTrustAssessment.fourLayerEnforcement` block written by the phase
 * controller at terminal certification time to detect deferred deeper checks.
 *
 * Rules:
 *   - releaseStatus = withheld           → depth = "none"  (not released)
 *   - certificationStatus = uncertified  → depth = "none"  (not certified)
 *   - certified, no cognitive signal     → depth = "full"  (legacy session — preserve prior trust)
 *   - certified, deeper checks ran       → depth = "full"
 *   - certified, deeper checks deferred  → depth = "preliminary"
 */
export function deriveCertificationDepth(
  reportState: ReportStateFields,
  adaptiveIntelligence: Record<string, unknown> | null | undefined,
): CertificationStatusDescriptor {
  const ai = adaptiveIntelligence || {};
  const cogTrust = ai.cognitiveTrustAssessment as Record<string, unknown> | undefined;
  const fourLayer = cogTrust?.fourLayerEnforcement as Record<string, unknown> | undefined;

  if (reportState.releaseStatus === "withheld") {
    return {
      depth: "none",
      label: "Not released",
      detail: "Answer was withheld and is not safe to act on.",
      pendingChecks: [],
    };
  }

  if (reportState.certificationStatus !== "certified") {
    const detail = reportState.answerQuality === "fail"
      ? "Answer did not pass the quality gate."
      : reportState.structuralIntegrity === "fail"
        ? "Answer failed a structural integrity check."
        : "Answer was not certified.";
    return { depth: "none", label: "Not certified", detail, pendingChecks: [] };
  }

  // Certified path — check whether deeper cognition layers actually ran.
  // If the cognitive trust signal is absent (legacy session or non-cognitive
  // run), fall back to a read-time backfill that infers deeper-check coverage
  // from whatever artifacts the session does carry. This covers sessions that
  // finished before fourLayerEnforcement was written, or that ran on cognitive
  // paths which never populate it. See inferLegacyFourLayerCoverage() below.
  let consequencePassed: boolean;
  let adversarialPassed: boolean;
  if (fourLayer) {
    consequencePassed = fourLayer.consequenceSimComplete === true;
    adversarialPassed = fourLayer.adversarialHardModePassed === true;
  } else {
    const inferred = inferLegacyFourLayerCoverage(ai);
    if (inferred === null) {
      // Truly no cognitive signal at all — preserve prior trust.
      return {
        depth: "full",
        label: "Fully certified",
        detail: "All certification checks completed.",
        pendingChecks: [],
      };
    }
    consequencePassed = inferred.consequencePassed;
    adversarialPassed = inferred.adversarialPassed;
  }

  const pending: string[] = [];
  if (!consequencePassed) pending.push("Consequence review");
  if (!adversarialPassed) pending.push("Adversarial review");

  if (pending.length === 0) {
    return {
      depth: "full",
      label: "Fully certified",
      detail: "All certification checks completed.",
      pendingChecks: [],
    };
  }

  const labelSuffix = pending.length === 1
    ? `${pending[0].toLowerCase()} pending`
    : "deeper review pending";
  const detail = `Answer delivered, but ${pending.map(p => p.toLowerCase()).join(" and ")} did not run on this session.`;

  return {
    depth: "preliminary",
    label: `Preliminary — ${labelSuffix}`,
    detail,
    pendingChecks: pending,
  };
}

/**
 * Convenience: derive a short human-readable summary sentence for the report.
 * Used in the "Session #81 scenario" requirement.
 */
export function deriveReportSummary(fields: ReportStateFields): string {
  const { runStatus, structuralIntegrity, answerQuality, certificationStatus, releaseStatus } = fields;

  if (runStatus !== "completed" && runStatus !== "hardlocked") {
    return "Run did not complete.";
  }
  if (structuralIntegrity === "fail") {
    return "Execution failed structural integrity check.";
  }
  if (answerQuality === "fail") {
    return "Structurally complete, quality insufficient.";
  }
  if (answerQuality === "provisional") {
    return "Structurally complete, quality provisional — review recommended.";
  }
  if (certificationStatus === "certified" && releaseStatus === "released") {
    return "Certified — safe to act.";
  }
  return "Analysis complete — review before acting.";
}

// ── Task #650: Snapshot-first report state extraction ────────────────────────

/**
 * Extract ReportStateFields directly from a terminalTruthSnapshot.
 *
 * Global read rule (Task #650): all consumers must read terminal session state
 * from the snapshot once it exists. Call this when a snapshot is present,
 * and computeReportState() only as the fallback for pre-contract sessions.
 *
 * Maps snapshot fields → ReportStateFields with the same cross-field truth
 * rules enforced via enforceReportTruth().
 */
export function extractReportStateFromSnapshot(
  snapshot: Record<string, unknown>,
): ReportStateFields {
  // All fields read exclusively from the snapshot — no re-derivation.
  // certificationStatus and releaseStatus were pre-computed at snapshot creation time.
  const runStatus: RunStatus = "completed"; // snapshot only exists for completed sessions
  const structuralIntegrity = (snapshot.integrityState as "pass" | "degraded" | "fail") || "fail";
  const answerQuality = (snapshot.qualityGateState as AnswerQuality) || "fail";
  const deliveryState = (snapshot.deliveryState as DeliveryState | null) || null;
  const certificationStatus = ((snapshot.certificationStatus as CertificationStatus | undefined) ?? "uncertified") as CertificationStatus;
  const releaseStatus = ((snapshot.releaseStatus as ReleaseStatus | undefined) ?? "withheld") as ReleaseStatus;

  // publicAnswerQuality: read from snapshot if present; otherwise fall back to answerQuality
  const publicAnswerQuality = ((snapshot.publicAnswerQuality as AnswerQuality | undefined) ?? answerQuality) as AnswerQuality;

  return enforceReportTruth({ runStatus, structuralIntegrity, answerQuality, publicAnswerQuality, certificationStatus, releaseStatus });
}

/**
 * Snapshot-first wrapper for computeReportState.
 *
 * Global read rule (Task #650): when a terminalTruthSnapshot exists, read exclusively from it.
 * Shadow recomputation is forbidden after snapshot creation.
 *
 * snapshotStatus semantics:
 *   "created"  + snapshot present  → read from snapshot (authoritative)
 *   "pending"  + no snapshot       → return degraded pending state (no recomputation)
 *   "failed"   + no snapshot       → return consistent failed state (no recomputation)
 *   null       + no snapshot       → legacy session → fall back to computeReportState()
 *
 * Use this in any route handler that previously called computeReportState() directly.
 */
export function computeReportStateSnapshotFirst(
  snapshot: Record<string, unknown> | null | undefined,
  sessionStatus: string,
  finalStatus: string | null | undefined,
  outputStatus: string | null | undefined,
  integrityScore: number,
  adaptiveIntelligence: Record<string, unknown> | null | undefined,
  snapshotStatus?: string | null,
): ReportStateFields {
  // ── Snapshot present → read exclusively from it (authoritative) ──
  if (snapshot && typeof snapshot === "object" && snapshot.terminalClass) {
    return extractReportStateFromSnapshot(snapshot);
  }

  // ── Snapshot absent but expected (post-contract session) ──
  if (snapshotStatus === "pending") {
    // Snapshot creation in progress — return conservative pending state, never recompute
    return enforceReportTruth({
      runStatus: "completed",
      structuralIntegrity: "degraded",
      answerQuality: "provisional",
      publicAnswerQuality: "provisional",
      certificationStatus: "uncertified",
      releaseStatus: "withheld",
    });
  }
  if (snapshotStatus === "failed") {
    // Snapshot creation failed — return consistent failed state, never recompute
    return enforceReportTruth({
      runStatus: "completed",
      structuralIntegrity: "fail",
      answerQuality: "fail",
      publicAnswerQuality: "fail",
      certificationStatus: "uncertified",
      releaseStatus: "withheld",
    });
  }

  // ── Legacy session (snapshotStatus=null) → fall back to recomputation ──
  // This path is ONLY for sessions finalized before the snapshot contract was introduced.
  return computeReportState(sessionStatus, finalStatus, outputStatus, integrityScore, adaptiveIntelligence);
}

/**
 * deriveRunState: maps existing canonical report fields to one of three high-level run states.
 *
 * Precedence (strict — do not reorder):
 *   1. FAILED  — answer-critical path incomplete, answer not delivered, or structural failure
 *   2. CERTIFIED — answer delivered, answerPathComplete, certificationPathComplete, certification
 *                  passed, and integrity meets the existing certification threshold (75)
 *   3. PROVISIONAL — answer delivered, answerPathComplete, no blocking failure
 *
 * Low integrity alone MUST NOT cause FAILED — it results in PROVISIONAL.
 * The certification threshold (75) is the same as getCertificationTier() / computeReportState().
 */
/** @deprecated Task #993 — alias of canonical `TerminalState`. */
export type RunStateLabel = TerminalState;

export function deriveRunState(params: {
  reportState: ReportStateFields;
  integrityScore: number;
  answerPathComplete: boolean;
  certificationPathComplete: boolean;
}): RunStateLabel {
  const { reportState, integrityScore, answerPathComplete, certificationPathComplete } = params;
  const { releaseStatus, structuralIntegrity, certificationStatus, runStatus, answerQuality } = reportState;

  // Answer is only "delivered" when it was actually released for display.
  const answerDelivered = releaseStatus === "released" || releaseStatus === "advisory_only";

  // Explicit blocking conditions from all canonical report-state fields.
  // runStatus "failed" and answerQuality "fail" are hard-FAILED regardless of other fields;
  // structuralIntegrity "fail" blocks even when delivery otherwise succeeded.
  const isRunFailed = runStatus === "failed";
  const isQualityFailed = answerQuality === "fail";
  const isStructuralFailure = structuralIntegrity === "fail";

  // FAILED: any blocking condition or missing answer path.
  if (!answerDelivered || !answerPathComplete || isStructuralFailure || isRunFailed || isQualityFailed) {
    return "withheld";
  }

  // CERTIFIED: all paths complete, certification passed, integrity meets existing threshold.
  const CERTIFICATION_THRESHOLD = 75;
  if (
    certificationPathComplete &&
    certificationStatus === "certified" &&
    integrityScore >= CERTIFICATION_THRESHOLD
  ) {
    return "certified";
  }

  // PROVISIONAL: answer delivered, answer path complete, no blocking failure.
  return "advisory";
}

/**
 * Snapshot-first wrapper for normalizeOutputStatus.
 *
 * Global read rule (Task #650): when a terminalTruthSnapshot exists, read deliveryState from it.
 * Shadow recomputation is forbidden after snapshot creation.
 *
 * snapshotStatus semantics:
 *   "created"  + snapshot present  → return snapshot.deliveryState (authoritative)
 *   "pending"  + no snapshot       → return null (pending window; caller must propagate snapshotPending)
 *   "failed"   + no snapshot       → return "failed_structural" (consistent failure state)
 *   null       + no snapshot       → legacy session → fall back to normalizeOutputStatus()
 */
export function normalizeOutputStatusSnapshotFirst(
  snapshot: Record<string, unknown> | null | undefined,
  rawOutputStatus: string | null | undefined,
  snapshotStatus?: string | null,
): DeliveryState | null {
  // ── Snapshot present → read exclusively from it (authoritative) ──
  if (snapshot && typeof snapshot === "object" && "deliveryState" in snapshot) {
    return (snapshot.deliveryState as DeliveryState | null) || null;
  }

  // ── Snapshot absent but expected (post-contract session) ──
  if (snapshotStatus === "pending") {
    // Pending window: no recomputation — caller must emit snapshotPending=true to client
    return null;
  }
  if (snapshotStatus === "failed") {
    // Snapshot creation failed — return consistent failure state
    return "failed_structural";
  }

  // ── Legacy session (snapshotStatus=null) → fall back to recomputation ──
  return normalizeOutputStatus(rawOutputStatus);
}
