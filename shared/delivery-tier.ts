// ═══════════════════════════════════════════════════════════════════════════
// DELIVERY TIER — Task #911 (collapsed by Task #993)
//
// Three-tier classification for completed runs. Task #993 unified this
// vocabulary with `PublicationState`. The canonical type now lives in
// `shared/terminal-state.ts`:
//
//   certified  — usable answer + full certification path passed
//   advisory   — usable answer + certification path did not fully pass
//                (renamed from PROVISIONAL)
//   withheld   — no usable answer was released to the user
//                (renamed from FAILED; the prior FAILED bucket survives
//                only as a `technical_failure_code` flag on the
//                assessment so admin views can distinguish "no usable
//                answer was produced" from "operator refused")
//
// `DeliveryTier` is kept as a deprecated TYPE alias of `TerminalState`
// for back-compat. New code should import `TerminalState` directly.
// ═══════════════════════════════════════════════════════════════════════════

import {
  TERMINAL_STATE_BANNERS,
  coerceTerminalState,
  type TerminalState,
  type TerminalStateBanner,
} from "./terminal-state";

/** @deprecated Task #993 — use `TerminalState` from `shared/terminal-state.ts`. */
export type DeliveryTier = TerminalState;

/** Inputs to the deterministic tier assessor. All optional so callers can
 *  pass whatever signal set is available on their surface. */
export interface TerminalAssessmentInput {
  /** Resolver's structural status — "delivered" | "delivered_provisional" |
   *  "withheld" | "failed_structural" | (legacy strings tolerated). */
  resolvedOutputStatus?: string | null;
  /** Resolver's chosen source label, e.g. "canonical_synthesized_output",
   *  "validated_public_decision_output", "provisional_baseline_fallback",
   *  "withhold_message". */
  finalPublicAnswerSource?: string | null;
  /** Final string about to be shown to the user. */
  finalPublicAnswer?: string | null;
  /** Class of the final string per ades-containment ("user_final_answer"
   *  vs "withhold_message"). */
  finalPublicAnswerClass?: string | null;
  /** Canonical certification verdict from report-state. */
  certificationStatus?: "certified" | "uncertified" | null;
  /** Resolver reasons (used to tag blocking failures for admin views). */
  resolverReasons?: string[];
  /** Hard-withhold gate signals. */
  isHardWithheld?: boolean;
  terminalClass?: string | null;
  withholdReasonCode?: string | null;
  withholdReasonDetail?: string | null;
  /** Raw candidates so we can detect a substantively usable answer even
   *  when the resolver itself selected the canned withhold message. */
  synthesizedOutput?: string | null;
  standardOutput?: string | null;
}

/** Canonical deterministic tier assessment. Computed once, consumed by
 *  every completed-run surface.
 *
 *  Task #993: `delivery_tier` is now `TerminalState` (lowercase). The
 *  prior FAILED bucket is collapsed into `withheld`; when the run hit
 *  that bucket because no usable answer was produced (rather than an
 *  operator/safety refusal), `technical_failure_code` is set so admin
 *  views can still distinguish the two causes. */
/**
 * Coerce a persisted TerminalAssessment to canonical lowercase vocabulary.
 * Pre-#993 rows may have `delivery_tier` stored as the legacy uppercase
 * vocabulary (CERTIFIED / PROVISIONAL / FAILED). Apply on every read of
 * `session.terminalAssessment` JSON column. Synthesizes a
 * `technical_failure_code` for legacy no-usable-answer rows so callers
 * never lose the "system-could-not-produce" signal.
 */
export function coerceTerminalAssessment(value: unknown): TerminalAssessment | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const tier = coerceTerminalState(raw.delivery_tier);
  if (!tier) return null;
  const wasLegacyFailed =
    typeof raw.delivery_tier === "string" &&
    raw.delivery_tier.trim().toLowerCase() === "failed";
  let technical_failure_code = (raw.technical_failure_code as string | null | undefined) ?? null;
  if (tier === "withheld" && wasLegacyFailed && !technical_failure_code) {
    technical_failure_code = "legacy_failed_state";
  }
  return {
    usable_answer_exists: Boolean(raw.usable_answer_exists),
    certification_passed: Boolean(raw.certification_passed),
    answer_critical_failures: Array.isArray(raw.answer_critical_failures)
      ? (raw.answer_critical_failures as string[])
      : [],
    non_answer_critical_failures: Array.isArray(raw.non_answer_critical_failures)
      ? (raw.non_answer_critical_failures as string[])
      : [],
    blocking_failures: Array.isArray(raw.blocking_failures)
      ? (raw.blocking_failures as string[])
      : [],
    delivery_tier: tier,
    technical_failure_code,
  };
}

export interface TerminalAssessment {
  usable_answer_exists: boolean;
  certification_passed: boolean;
  /** Failures that destroy usability (route to `withheld`). */
  answer_critical_failures: string[];
  /** Failures that block certification but do not destroy usability
   *  (route to `advisory` when an answer exists). */
  non_answer_critical_failures: string[];
  /** Union of the two failure lists for callers that don't need the split. */
  blocking_failures: string[];
  /** Canonical terminal state (lowercase). */
  delivery_tier: TerminalState;
  /** Diagnostic flag — present when the assessment chose `withheld`
   *  because the system could not produce a usable answer (the prior
   *  FAILED bucket). Null/undefined for safety-refused withholds and for
   *  successful certified/advisory runs. */
  technical_failure_code?: string | null;
  /** Task #1622 — Governing-State Drift metadata, merged in by the
   *  canonical terminal-assessment write in routes.ts.
   *  Null/undefined when no drift was detected or enforcement did not run. */
  governingStateDrift?: Record<string, unknown> | null;
}

/** @deprecated Task #993 — alias of `TerminalStateBanner`. */
export type DeliveryTierBanner = TerminalStateBanner;

/** @deprecated Task #993 — alias of `TERMINAL_STATE_BANNERS`. Kept so
 *  existing imports continue to compile without churn. */
export const DELIVERY_TIER_BANNERS: Record<DeliveryTier, DeliveryTierBanner> =
  TERMINAL_STATE_BANNERS;

// ── Substantive content detection ──────────────────────────────────────────
//
// "Usable" means a person can read the text and gain substantive decision
// value from it. NOT the same as "fully certified."

/** Floor for "the body has any substantive prose at all" — a concise
 *  but real answer (a short recommendation, a one-paragraph decision)
 *  must clear this bar. A hard 600-char gate would misclassify legitimate
 *  short answers as FAILED and was rejected during code review. */
export const MIN_USABLE_ANSWER_LENGTH = 120;

/** Stricter floor used ONLY for the rescue path, where we are deciding
 *  whether to surface an upstream synthesizedOutput / standardOutput as
 *  PROVISIONAL when the resolver chose the canned withhold message.
 *  Mirrors the threshold the Task #825 provisional baseline fallback
 *  already uses, so rescue is conservative. */
export const MIN_RESCUE_ANSWER_LENGTH = 600;

// Internal-diagnostic / non-deliverable markers. Mirrors the resolver's
// containsNonDeliverableArtifact patterns so the shared assessor can run
// on the client too without importing server-only modules.
const NON_DELIVERABLE_MARKERS: RegExp[] = [
  /ades_ok\b/i,
  /ades_blocking_withhold_required/i,
  /\[ades\]/i,
  /internal_enforcement_diagnostic/i,
  /ades_warning_recoverable/i,
  /ades_contradiction_repairable/i,
  /ades_contradiction_unresolved/i,
  /Output cannot be delivered\s*[—-]\s*enforcement failure/i,
];

// Refusal/apology markers. A short body dominated by these patterns is NOT
// a usable answer; it is the system saying it cannot give one. These are a
// conservative subset of shared/refusal-patterns intentionally kept minimal
// here to avoid duplicating that file's evolving regex set.
const REFUSAL_DOMINATED_MARKERS: RegExp[] = [
  /^\s*(?:i\s+)?(?:can(?:not|'t)|am unable to)\s+(?:provide|generate|give|produce|complete)/i,
  /^\s*sorry[, ]/i,
  /please\s+(?:try\s+again|rephrase|clarify)/i,
  /unable to (?:complete|produce|provide)/i,
];

/** True when the candidate string is substantively usable on its own —
 *  free of internal-diagnostic leaks and not dominated by refusal/apology
 *  framing. Pure content predicate; does not consider certification state.
 *
 *  `minLength` is configurable so the canonical assessor can use a low
 *  floor for already-delivered resolver output (a concise but valid
 *  answer must not be misclassified as FAILED) while the rescue path
 *  uses the higher MIN_RESCUE_ANSWER_LENGTH bar. */
export function hasUsableAnswerText(
  text: string | null | undefined,
  minLength: number = MIN_USABLE_ANSWER_LENGTH,
): boolean {
  if (!text || typeof text !== "string") return false;
  const trimmed = text.trim();
  if (trimmed.length < minLength) return false;
  for (const marker of NON_DELIVERABLE_MARKERS) {
    if (marker.test(trimmed)) return false;
  }
  // Refusal-dominated check: only triggered when the body is *short* and
  // led by a refusal phrase. A long substantive answer that happens to
  // mention "I cannot guarantee X" mid-paragraph is still usable.
  if (trimmed.length < 1500) {
    for (const marker of REFUSAL_DOMINATED_MARKERS) {
      if (marker.test(trimmed)) return false;
    }
  }
  return true;
}

// ── Core question A: is there a usable answer? ─────────────────────────────
export function hasUsableAnswer(input: TerminalAssessmentInput): boolean {
  // Hard-withhold means the system has structurally decided no answer is
  // safe to release. That is by definition not a usable answer.
  if (input.isHardWithheld === true) return false;

  // If the resolver delivered something it considers a user-final answer,
  // and the displayed body has substantive prose, it is usable. We use
  // the loose floor here because the resolver has already vouched for
  // this content as the user-facing answer. A short certified answer
  // must not be misclassified as FAILED.
  if (
    input.finalPublicAnswerClass === "user_final_answer" &&
    hasUsableAnswerText(input.finalPublicAnswer)
  ) {
    return true;
  }

  // Rescue branch — only honored when the resolver actually surfaced
  // upstream content as the user-facing answer (resolvedOutputStatus
  // is "delivered" and finalPublicAnswerSource is the synthesis/baseline
  // path, NOT a withholding status). This guarantees tier/content
  // alignment: we never tell the user PROVISIONAL while displaying the
  // canned withhold message.
  const resolverActuallySurfacedRescue =
    input.resolvedOutputStatus === "delivered" &&
    input.finalPublicAnswerClass === "user_final_answer" &&
    (input.finalPublicAnswerSource === "synthesized_output" ||
      input.finalPublicAnswerSource === "provisional_baseline_fallback" ||
      input.finalPublicAnswerSource === "standard_output");
  if (resolverActuallySurfacedRescue) {
    if (hasUsableAnswerText(input.synthesizedOutput, MIN_RESCUE_ANSWER_LENGTH)) return true;
    if (hasUsableAnswerText(input.standardOutput, MIN_RESCUE_ANSWER_LENGTH)) return true;
  }

  return false;
}

// ── Core question B: did certification pass? ───────────────────────────────
//
// Reads existing certification signals; does NOT redefine certification
// rules. A run is treated as certified iff:
//   - the resolver delivered (not provisional fallback, not withhold), AND
//   - report-state's certificationStatus is "certified" (or absent — in
//     which case the resolver source label is the authoritative signal).
export function passedCertification(input: TerminalAssessmentInput): boolean {
  if (input.isHardWithheld === true) return false;
  if (input.certificationStatus === "uncertified") return false;
  // Resolver explicitly fell back to the provisional baseline path.
  if (input.resolvedOutputStatus === "delivered_provisional") return false;
  if (input.finalPublicAnswerSource === "provisional_baseline_fallback") return false;
  // Task #995: advisory_recovery is delivered, but it is *not* certified —
  // it carries an explicit conditional/IF-THEN posture and must surface as
  // advisory in publication state, never as canonical/certified.
  if (input.finalPublicAnswerSource === "advisory_recovery") return false;
  if (input.resolvedOutputStatus === "withheld") return false;
  if (input.resolvedOutputStatus === "failed_structural") return false;
  // Certified only when the resolver landed on a delivered-certified path.
  if (input.resolvedOutputStatus === "delivered") {
    // certificationStatus may be null on legacy/partial inputs. When the
    // resolver delivered a canonical or validated candidate AND no signal
    // says uncertified (already short-circuited above), treat as certified.
    return true;
  }
  return input.certificationStatus === "certified";
}

// ── Failure classification ─────────────────────────────────────────────────
//
// Drives admin/diagnostic visibility (see task §15). User-visible tier is
// the deterministic mapping below; failure lists are surfacing detail.

const ANSWER_CRITICAL_REASON_PATTERNS: RegExp[] = [
  /missing_decision/i,
  /missing_reasoning/i,
  /synthesis_corrupt/i,
  /core_contradiction/i,
  /missing_risk/i,
  /refusal/i,
  /failed_structural/i,
  /failed_phase_gate/i,
  /failed_integrity_gate/i,
  /ades_(?:hard_fail|contamination)/i,
];

function classifyFailures(input: TerminalAssessmentInput): {
  answerCritical: string[];
  nonAnswerCritical: string[];
} {
  const answerCritical: string[] = [];
  const nonAnswerCritical: string[] = [];

  if (input.isHardWithheld && input.terminalClass) {
    answerCritical.push(input.terminalClass);
  }
  if (input.withholdReasonCode) {
    answerCritical.push(input.withholdReasonCode);
  }

  for (const reason of input.resolverReasons ?? []) {
    const isCritical = ANSWER_CRITICAL_REASON_PATTERNS.some(p => p.test(reason));
    if (isCritical) answerCritical.push(reason);
    else if (reason.startsWith("candidate_rejected:")) nonAnswerCritical.push(reason);
  }

  // Resolver fell back to provisional baseline → certification path
  // failed but the answer survived. Surface as non-answer-critical so
  // admin views can reason about it.
  if (
    input.resolvedOutputStatus === "delivered_provisional" ||
    input.finalPublicAnswerSource === "provisional_baseline_fallback"
  ) {
    nonAnswerCritical.push("certification_path_incomplete:provisional_baseline_used");
  }
  if (input.certificationStatus === "uncertified" && nonAnswerCritical.length === 0 && answerCritical.length === 0) {
    nonAnswerCritical.push("certification_status_uncertified");
  }

  return { answerCritical, nonAnswerCritical };
}

// ── Deterministic tier mapping ─────────────────────────────────────────────
export function assessDeliveryTier(input: TerminalAssessmentInput): TerminalAssessment {
  const usable = hasUsableAnswer(input);
  const certified = passedCertification(input);
  const { answerCritical, nonAnswerCritical } = classifyFailures(input);

  let tier: TerminalState;
  let technicalFailureCode: string | null = null;
  if (usable && certified) {
    tier = "certified";
  } else if (usable && !certified) {
    tier = "advisory";
  } else {
    // Task #993: prior FAILED bucket is now `withheld` + diagnostic flag.
    // The flag distinguishes "system could not produce a usable answer"
    // from operator/safety refusals (which leave the flag null).
    tier = "withheld";
    if (!input.isHardWithheld && !input.withholdReasonCode) {
      technicalFailureCode = "no_usable_answer_produced";
    }
  }

  return {
    usable_answer_exists: usable,
    certification_passed: certified,
    answer_critical_failures: answerCritical,
    non_answer_critical_failures: nonAnswerCritical,
    blocking_failures: [...answerCritical, ...nonAnswerCritical],
    delivery_tier: tier,
    technical_failure_code: technicalFailureCode,
  };
}

/** @deprecated Task #993 — alias of `getTerminalStateBanner`. */
export { getTerminalStateBanner as getDeliveryTierBanner } from "./terminal-state";
