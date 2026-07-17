// Public response assembler — entry point for the new output architecture
// (task #773).
//
// Responsibilities:
//   1. Take an InternalAssessment + the synthesized answer string.
//   2. Pick the response mode via `selectResponseMode(assessment)`.
//   3. Run the matching generator (honest_failure | qualified | strong).
//   4. Apply the banned-language and naked-estimate filters as a final
//      pass. If a filter hit lands on a string field that can't be safely
//      dropped, we collapse the response into honest_failure.
//   5. Return the typed PublicResponse, OR `null` when the
//      `PUBLIC_RESPONSE_V2` feature flag is OFF.
//
// The legacy generator-registry seam (registerGenerator / __resetGeneratorsForTests)
// is preserved so tests and adapters can swap implementations.

import type {
  PublicResponse,
  ConfidencePosture,
  InternalAssessment,
  AnswerabilityBand,
} from "@shared/canonical-types";
import { featureFlags } from "../feature-flags";
import { generateHonestFailureResponse } from "./honest-failure-generator";
import { generateQualifiedAnswerResponse } from "./qualified-answer-generator";
import { generateStrongAnswerResponse } from "./strong-answer-generator";
import {
  inspectStrings,
  containsBannedLanguage,
  containsNakedEstimate,
  repairNakedEstimates,
  type FilterReport,
} from "./banned-language-filter";
import { sanitizePublicOutput } from "@shared/sanitize-public-output";
import { repairCorruption, SIX_STAGE_FILTER_PIPELINE } from "@shared/source-precedence";
import { detectMaterialDisagreement } from "./disagreement-detector";
import {
  applyEvidenceBasis,
  passesNoForcedAnswer,
} from "./embedded-signals";
import {
  deriveCalibrationApplication,
  type CalibrationProfileSnapshot,
  type CalibrationApplication,
} from "@shared/calibration-contract";
import {
  recoverFromSnapshot,
  type BestDecisionPayload,
} from "@shared/best-decision-payload";
import {
  applyConfidenceAlignedResolution,
  type ConfidenceResolutionInput,
} from "./confidence-resolution-layer";
import { toPublicConfidenceResolution } from "@shared/confidence-resolution";

export type ResponseMode = "honest_failure" | "qualified" | "strong";

export interface PublicResponseGenerator {
  mode: ResponseMode;
  generate(
    assessment: InternalAssessment,
    synthesizedAnswer: string | null,
  ): PublicResponse;
}

const generators = new Map<ResponseMode, PublicResponseGenerator>();

/** Register a generator for a given mode. Idempotent overwrite. */
export function registerGenerator(generator: PublicResponseGenerator): void {
  generators.set(generator.mode, generator);
}

/** Test-only: clear the generator registry (then re-register defaults). */
export function __resetGeneratorsForTests(): void {
  generators.clear();
  registerDefaultGenerators();
}

function registerDefaultGenerators(): void {
  registerGenerator({ mode: "honest_failure", generate: generateHonestFailureResponse });
  registerGenerator({ mode: "qualified", generate: generateQualifiedAnswerResponse });
  registerGenerator({ mode: "strong", generate: generateStrongAnswerResponse });
}
registerDefaultGenerators();

const BAND_TO_MODE: Record<AnswerabilityBand, ResponseMode> = {
  low: "honest_failure",
  qualified: "qualified",
  strong: "strong",
};

const MODE_TO_POSTURE: Record<ResponseMode, ConfidencePosture> = {
  honest_failure: "not_enough_signal",
  qualified: "useful_but_conditional",
  strong: "strongly_supported",
};

/**
 * Pick the response mode for an assessment. Bands map directly to modes.
 * Safe default biases toward honest_failure on any unrecognized input.
 */
export function selectResponseMode(assessment: InternalAssessment): ResponseMode {
  return BAND_TO_MODE[assessment.answerability] ?? "honest_failure";
}

/**
 * Apply the banned-language + naked-estimate filters. Strategy:
 *   - Drop any single string field that has a hit. Array fields drop only
 *     the offending element.
 *   - If after filtering the response no longer carries any substantive
 *     content, OR the `answer` field itself was dropped on a qualified or
 *     strong response, collapse to honest_failure with a containment reason.
 */
export function applyContentFilters(
  response: PublicResponse,
  bestDecisionPayload?: BestDecisionPayload | null,
  userInputText?: string,
): { response: PublicResponse; report: FilterReport; collapsed: boolean } {
  const cleaned: PublicResponse = { ...response };
  const report: FilterReport = { bannedHits: [], unlabeledEstimates: [] };

  // Task #1140: scrubString now does TWO repairs before any nuke:
  //   1. sanitizePublicOutput strips internal HTML-comment markers
  //      (BLOCK_*, DEPTH_PREVIEW, etc) so they cannot trip the
  //      banned-internal-token check.
  //   2. repairNakedEstimates rewrites every naked numeric / odds
  //      estimate to a labeled form. Only after both repairs has run
  //      do we ask the banned-language predicate whether to nuke.
  // The historical behavior (nuke on any naked estimate) is preserved
  // as a final safety net for the unrepairable verb-style case
  // ("highly likely") — those still drop the field.
  // Architect-fix (2026-04-28): destructive-collapse log lines must
  // emit a consistent, structured shape so the [PUBLIC-FALLBACK] grep
  // can be parsed mechanically. Every DROP line carries:
  //   site=<where> rule=<which check> field=<which field>
  //   trigger=<the exact triggering substring, JSON-quoted, ≤80 chars>
  //   srcLen=<input length pre-sanitize>
  //   sanitizedLen=<length after sanitize+repair, before the failing check>
  // No body sample is included beyond the triggering substring (which
  // is itself the literal banned/naked match — not free-form content).
  const scrubString = (s: string, field: string): string | null => {
    // 6-stage filter pipeline (assembler arm):
    //   stage 1 strip_markers           → sanitizePublicOutput
    //   stage 2 repair_corruption       → repairCorruption
    //   stage 3 repair_naked_estimates  → repairNakedEstimates
    //   stage 4 banned_language_check   → containsBannedLanguage (below)
    //   stages 5/6 (truth_integrity_gate / serialize) live above this fn.
    // Locked declaration: SIX_STAGE_FILTER_PIPELINE.
    const srcLen = s.length;
    const stage1 = sanitizePublicOutput(s);
    const stage2 = repairCorruption(stage1);
    // Task #2366: pass userInputText so user-stated numbers are not labeled.
    // When userInputText is provided, repairNakedEstimates leaves user-stated
    // values unlabeled in `candidate`. Those unlabeled values would otherwise
    // trip the containsNakedEstimate gate and drop the field. To prevent that
    // false positive, we run the naked-estimate check on the fully-labeled
    // version of the text (all values labeled, no provenance suppression).
    // Only unrepairable probability-verb estimates fail this check.
    // For array fields, `candidate` is used as the returned text, so
    // user-stated values remain correctly unlabeled in the public output.
    const repair = repairNakedEstimates(stage2, userInputText);
    const candidate = repair.text;
    const sanitizedLen = candidate.length;
    const banned = containsBannedLanguage(candidate);
    if (banned) {
      report.bannedHits.push({ ...banned, field });
      console.log(
        `[PUBLIC-FALLBACK] site=scrubString rule=banned-language field=${field} ` +
          `trigger=${JSON.stringify(banned.match.slice(0, 80))} ` +
          `srcLen=${srcLen} sanitizedLen=${sanitizedLen}`,
      );
      return null;
    }
    // Use fully-labeled text for the naked-estimate completeness check so that
    // user-stated values (suppressed from labeling) don't falsely drop the field.
    const _textForNakedCheck =
      userInputText !== undefined ? repairNakedEstimates(stage2).text : candidate;
    const naked = containsNakedEstimate(_textForNakedCheck);
    if (naked) {
      // Only an unrepairable naked estimate (probability-verb) reaches here.
      report.unlabeledEstimates.push({ ...naked, field });
      console.log(
        `[PUBLIC-FALLBACK] site=scrubString rule=naked-estimate-unrepairable field=${field} ` +
          `trigger=${JSON.stringify(naked.match.slice(0, 80))} ` +
          `srcLen=${srcLen} sanitizedLen=${sanitizedLen} ` +
          `unrepairable=${repair.unrepairableNakedRemains}`,
      );
      return null;
    }
    if (repair.repaired) {
      console.log(
        `[PUBLIC-FALLBACK] site=scrubString rule=naked-estimate-repaired field=${field} ` +
          `occurrences=${repair.occurrencesRewritten} srcLen=${srcLen} sanitizedLen=${sanitizedLen}`,
      );
    }
    return candidate;
  };

  // Task #1140: scrubArray now PROPAGATES the repaired text back into
  // the array. The previous filter-based form discarded scrubString's
  // repair output, so a naked-estimate item would be kept verbatim
  // (unrepaired) instead of replaced with its labeled rewrite. The new
  // form maps each element through scrubString and drops only the
  // elements scrubString rejected (returned null).
  const scrubArray = (arr: string[] | undefined, field: string): string[] | undefined => {
    if (!arr) return arr;
    const out: string[] = [];
    for (let i = 0; i < arr.length; i++) {
      const repaired = scrubString(arr[i], `${field}[${i}]`);
      if (repaired !== null) out.push(repaired);
    }
    return out.length > 0 ? out : undefined;
  };

  if (cleaned.answer !== undefined) {
    const kept = scrubString(cleaned.answer, "answer");
    if (kept === null) delete cleaned.answer;
  }
  if (cleaned.confidenceReason !== undefined) {
    const kept = scrubString(cleaned.confidenceReason, "confidenceReason");
    cleaned.confidenceReason = kept ?? "";
  }
  cleaned.whyImLeaningThisWay = scrubArray(cleaned.whyImLeaningThisWay, "whyImLeaningThisWay");
  cleaned.whatWeakensThisAnswer = scrubArray(cleaned.whatWeakensThisAnswer, "whatWeakensThisAnswer");
  cleaned.whatYouMayBeGettingWrong = scrubArray(cleaned.whatYouMayBeGettingWrong, "whatYouMayBeGettingWrong");
  cleaned.whatWouldChangeThisAnswer = scrubArray(cleaned.whatWouldChangeThisAnswer, "whatWouldChangeThisAnswer");
  cleaned.whatINeedFromYouNext = scrubArray(cleaned.whatINeedFromYouNext, "whatINeedFromYouNext");

  // ── Task #965: sanitize embedded-signal string fields ───────────────────
  // Per spec, if sanitization strips required content from any single
  // signal we suppress that signal entirely rather than render a partial.
  if (cleaned.decisiveFactor !== undefined) {
    const kept = scrubString(cleaned.decisiveFactor, "decisiveFactor");
    if (kept === null) delete cleaned.decisiveFactor;
  }
  if (cleaned.scopeBoundary !== undefined) {
    const kept = scrubString(cleaned.scopeBoundary, "scopeBoundary");
    if (kept === null) delete cleaned.scopeBoundary;
  }
  if (cleaned.falsifiability !== undefined) {
    const f = cleaned.falsifiability;
    const conditionKept = scrubString(f.condition, "falsifiability.condition");
    const timeframeKept = scrubString(f.timeframe, "falsifiability.timeframe");
    const impactKept = scrubString(f.expectedImpact, "falsifiability.expectedImpact");
    if (conditionKept === null || timeframeKept === null || impactKept === null) {
      delete cleaned.falsifiability;
    }
  }

  // Collapse rule: if the original was qualified/strong and we lost the
  // answer string, OR the confidenceReason was scrubbed empty, we cannot
  // honestly publish that posture — collapse to honest_failure.
  const hadAnswer = response.answer !== undefined && response.answer.length > 0;
  const lostAnswer = hadAnswer && cleaned.answer === undefined;
  const lostReason = !cleaned.confidenceReason || cleaned.confidenceReason.length === 0;
  const wasStrongOrQualified =
    response.confidencePosture === "strongly_supported" ||
    response.confidencePosture === "useful_but_conditional";

  // ── Task #989: staged degradation (replaces full-collapse rule) ──────
  // Old behavior: ANY lost field collapsed the entire response to
  // honest_failure. New behavior:
  //   1. lostReason alone is NOT a collapse trigger — fill with a neutral
  //      placeholder so the answer survives.
  //   2. lostAnswer on a strong/qualified response triggers snapshot
  //      recovery first (literal slice, no paraphrase).
  //   3. Only when BOTH the answer is lost AND no snapshot can rebuild it
  //      do we fall back to honest_failure.
  if (lostReason) {
    cleaned.confidenceReason = bestDecisionPayload?.rationale && bestDecisionPayload.rationale.length > 0
      ? bestDecisionPayload.rationale
      : "Reasoning detail was suppressed by content filters; the substantive answer is preserved above.";
    console.log(`[PIPELINE-PRESERVE] Filled lost confidenceReason with ${bestDecisionPayload?.rationale ? "snapshot rationale" : "neutral placeholder"} — no collapse`);
  }

  if (lostAnswer && wasStrongOrQualified) {
    if (bestDecisionPayload) {
      const recovery = recoverFromSnapshot(bestDecisionPayload);
      if (recovery.recoverable && recovery.answer) {
        cleaned.answer = recovery.answer;
        if (recovery.decisiveFactor && !cleaned.decisiveFactor) cleaned.decisiveFactor = recovery.decisiveFactor;
        if (recovery.confidenceReason && (!cleaned.confidenceReason || cleaned.confidenceReason.length === 0)) {
          cleaned.confidenceReason = recovery.confidenceReason;
        }
        console.log(`[PIPELINE-PRESERVE] Recovered lost answer from snapshot — no collapse (answer=${recovery.answer.length}ch)`);
        return { response: cleaned, report, collapsed: false };
      }
    }
    const collapsed: PublicResponse = {
      confidencePosture: "not_enough_signal",
      confidenceReason:
        "The drafted answer contained language that can't be published. Falling back to no-claim.",
    };
    if (cleaned.whatWeakensThisAnswer) collapsed.whatWeakensThisAnswer = cleaned.whatWeakensThisAnswer;
    if (cleaned.whatWouldChangeThisAnswer) collapsed.whatWouldChangeThisAnswer = cleaned.whatWouldChangeThisAnswer;
    console.log(`[PIPELINE-PRESERVE] No snapshot recovery available — collapsing to honest_failure (lostAnswer + no payload)`);
    return { response: collapsed, report, collapsed: true };
  }

  return { response: cleaned, report, collapsed: false };
}

/**
 * Entry point. Returns a `PublicResponse` only when the new path is enabled
 * AND a generator is registered for the selected mode. Otherwise returns
 * `null`, signaling the caller to use the legacy sanitizer-chain output.
 *
 * Pure function: does not mutate, sanitize, or wrap any legacy output.
 */

/**
 * BUG-004: Canonical publication authority object.
 * Both fields must be evaluated jointly — state alone is insufficient because
 * an advisory session can carry a WITHHELD_xx/HARDLOCK_xx reason code that
 * forces body suppression even when the coarse state is permissive.
 * This is a REQUIRED typed argument to both assembler entry-points.
 * Callers that cannot supply a real state must pass { state: null, reasonCode: null };
 * a null state is treated as fail-closed (body suppressed) so the assembler
 * never silently publishes output when authority is genuinely unknown.
 */
export interface PublicationAuthority {
  /** Persisted terminal state — source of truth for public mode + posture. */
  readonly state: import("@shared/terminal-state").TerminalState | null;
  /** Machine-readable reason code explaining why this state was assigned.
   *  Null when genuinely unavailable (legacy sessions); never undefined. */
  readonly reasonCode: string | null;
  /**
   * Explicit body/release permission derived from (state + reasonCode) by the
   * CALLER at construction time. Required so the assembler never re-derives
   * permission from fields that may have been independently mutated, and so
   * every call site must make an explicit, auditable decision about body access.
   *
   * Rules:
   *   "full"    — certified + no blocking reason code → full body allowed
   *   "partial" — advisory state → conditional body allowed
   *   "none"    — withheld/failed/null state OR WITHHELD_xx/HARDLOCK_xx reason code
   *               → body suppressed regardless of state
   *
   * Use `makePublicationAuthority(state, reasonCode)` to construct a correct
   * instance; do not set this field manually unless you have a test-specific reason.
   */
  readonly bodyPermission: BodyPermission;
}

/**
 * Canonical factory for PublicationAuthority — computes bodyPermission from
 * (state + reasonCode) via resolveBodyPermission so callers cannot supply an
 * inconsistent triple. Every production call site must use this or explicitly
 * justify the inline construction.
 */
export function makePublicationAuthority(
  state: import("@shared/terminal-state").TerminalState | null,
  reasonCode: string | null,
): PublicationAuthority {
  return {
    state,
    reasonCode,
    bodyPermission: resolveBodyPermission(state, reasonCode),
  };
}

export interface AssembleOptions {
  disagreementResolution?: {
    resolution?: string | null;
    decisiveFactor?: import("@shared/canonical-types").DisagreementDecisiveFactor | null;
  };
  /**
   * BUG-004 authority separation — the canonical state used for BEHAVIOURAL
   * mode selection (pickEffectiveMode), which may differ from authority.state.
   *
   * Background: `authority.state` is read from `session.publicationState` (the
   * persisted DB column) and governs body-permission enforcement. `modeState` is
   * read from `extractCanonicalPublicationState` (finalStatus / delivery_tier)
   * and governs whether mode selection is canonical-override or assessment-driven.
   *
   * The two can diverge: a session with `publicationState: "withheld"` but
   * `finalStatus: "knowledge_gap"` (non-terminal string) needs withheld body
   * permission but assessment-driven mode (knowledge_gap is not a TerminalState
   * so there is no canonical mode override). Passing `modeState: null` keeps the
   * assessment as the sole routing signal, while `authority.state: "withheld"`
   * correctly suppresses / passes the canonical withheld envelope.
   *
   * When omitted the assembler falls back to `authority.state` for both signals
   * (backwards-compatible for all callers that do not need the separation).
   */
  modeState?: import("@shared/terminal-state").TerminalState | null;
  /** Task #967 — calibration profile for the current run's context_key.
   *  When provided AND the profile is non-sparse with consistent signals,
   *  the assembler applies internal-only caps (never user-visible). */
  calibrationProfile?: CalibrationProfileSnapshot | null;
  /** Task #989 — frozen snapshot from the synthesizer. When present, the
   *  assembler uses it as the single source of truth for recovering an
   *  answer that downstream filters / no-forced-answer would otherwise
   *  collapse. Recovery is literal, never paraphrased. */
  bestDecisionPayload?: BestDecisionPayload | null;
  /** Task #1149 — locked posture / confidence ceiling produced by the
   *  truth integrity arbitration layer (stage 6 of the pipeline). The
   *  assembler treats `postureCeiling` as a strict ceiling: an existing
   *  posture stronger than the ceiling is downgraded to the ceiling.
   *  The ceiling can never RAISE the posture. The metadata is
   *  attached to the response on its `truthIntegrity` field for
   *  downstream telemetry / patent-aligned inspection. */
  truthIntegrity?: {
    postureCeiling: import("@shared/truth-integrity").GatePosture;
    confidenceTier: import("@shared/truth-integrity").ConfidenceTier;
    metadata: import("@shared/truth-integrity").TruthIntegrityMetadata;
  };
  /** Task #1253 — Confidence-Aligned Resolution Layer context. When
   *  provided, `finalizeResponse` runs the post-finalization formatter
   *  against the locked canonical final answer (the caller is
   *  responsible for sourcing it from `ai.finalPublicAnswer` /
   *  `terminalOutcome.finalAnswer`) and attaches the public-safe
   *  projection to `response.presentation`. The caller separately
   *  retains the full result (including `resolutionRejectedReason`)
   *  for admin diagnostics — this option is the public-boundary form. */
  confidenceResolution?: Omit<
    ConfidenceResolutionInput,
    "publicSafetyValidator"
  > & {
    /** Optional admin-side sink to receive the FULL formatter result.
     *  Invoked synchronously inside finalizeResponse with the raw
     *  ConfidenceResolutionResult — including admin-only fields — so
     *  callers can persist or log it for the admin diagnostic surface
     *  without leaking those fields onto the public response. */
    onResult?: (
      result: import("@shared/confidence-resolution").ConfidenceResolutionResult,
    ) => void;
  };
  /** Task #2366: The original user prompt text, used by
   *  `repairNakedEstimates` to suppress labeling of numbers the user
   *  explicitly stated. When absent, all naked numeric occurrences are
   *  labeled (prior behaviour preserved). */
  userInputText?: string;
  /**
   * CPA-V1 read lock. When present, publication was already decided and
   * persisted by the canonical arbiter/writer. The read path may sanitize or
   * format this exact body, but it may not re-run eligibility, replace it with
   * recovery text, collapse it to honest_failure, or apply confidence
   * resolution to a different body.
   */
  canonicalDecisionLocked?: {
    finalAnswer: string;
    publicationState: import("@shared/terminal-state").TerminalState | null;
    publicationReasonCode: string | null;
  };
}

/**
 * Map a canonical persisted publication state to a response mode. The
 * canonical terminal state is the source of truth for the public posture
 * (the answerability band can be stale relative to a re-judged terminal
 * outcome). Mapping (per task brief):
 *   certified → strong         (strongly_supported)
 *   advisory  → qualified      (useful_but_conditional)
 *   withheld  → honest_failure (not_enough_signal — the
 *                              withheld-equivalent at the
 *                              PublicResponse layer; the explicit
 *                              withheld delivery tier is carried at
 *                              the PublicOutcome layer)
 *
 * NOTE: legacy "FAILED" runs are coerced upstream to `"withheld"` by
 * `coerceTerminalState` (see shared/terminal-state.ts), so the
 * `withheld` arm above also covers the legacy failed bucket.
 */
function modeFromCanonicalState(
  state: import("@shared/terminal-state").TerminalState | null | undefined,
): ResponseMode | null {
  switch (state) {
    case "certified": return "strong";
    case "advisory": return "qualified";
    case "withheld": return "honest_failure";
    default: return null;
  }
}

/**
 * BUG-004: Resolve the body permission for a public-response assembly from the
 * CANONICAL AUTHORITY OBJECT { state + reasonCode }.  Both signals are required
 * for the correct decision — state alone is insufficient because an advisory
 * state can still have a WITHHELD_* or HARDLOCK_* reason code that means the
 * body must be withheld (e.g. a last-resort advisory fallback with a reason code
 * that names an unsafe output). Publication-state and reason code must be
 * evaluated jointly so neither can drift independently.
 *
 *   "full"    — certified session, no blocking reason code → full body allowed
 *   "partial" — advisory session → advisory/conditional body allowed
 *   "none"    — withheld/failed state OR any WITHHELD_xx/HARDLOCK_xx reason code
 *               → body must be suppressed regardless of state
 */
export type BodyPermission = "full" | "partial" | "none";

export function resolveBodyPermission(
  state: import("@shared/terminal-state").TerminalState | null | undefined,
  reasonCode: string | null | undefined,
): BodyPermission {
  // ── Reason code check (BUG-004 core enforcement) ───────────────────────
  // WITHHELD_* or HARDLOCK_* reason codes force body suppression regardless
  // of state. This is the critical fix: an advisory session with a blocking
  // reason code must not emit a body, and neither state nor reason code can
  // drift independently to cause a leak.
  const code = (reasonCode ?? "").trim().toUpperCase();
  if (code.startsWith("WITHHELD_") || code.startsWith("HARDLOCK_")) return "none";

  // ── Explicit withheld state → suppress ────────────────────────────────
  if (state === "withheld") return "none";

  // ── Certified state → full body ────────────────────────────────────────
  if (state === "certified") return "full";

  // ── null/undefined state → fail-closed (body suppressed) ─────────────
  // A missing or unknown state means authority cannot be verified.
  // Fail-closed: callers that cannot supply real authority must pass
  // { state: null, reasonCode: null } through PublicationAuthority.
  if (!state) return "none";

  // ── Advisory (or any other non-withheld, non-certified state) → partial
  return "partial";
}

export function assemblePublicResponse(
  assessment: InternalAssessment,
  synthesizedAnswer: string | null,
  /** BUG-004: Required canonical authority — both state and reasonCode are
   *  evaluated jointly. Pass makePublicationAuthority(null, null) when the
   *  authority is genuinely unknown; mode selection falls back to assessment-driven
   *  routing rather than defaulting to "advisory" (the pre-BUG-004 fail-open path). */
  authority: PublicationAuthority,
  options?: AssembleOptions,
): PublicResponse | null {
  if (!featureFlags.publicResponseV2) return null;
  // BUG-004: Runtime null-guard for authority — belt-and-suspenders for callers that
  // bypass TypeScript (e.g. JS interop, deserialized JSON, or test mocks).
  // Fail-closed: a missing authority must never silently publish output.
  if (authority == null || typeof authority !== "object") {
    console.error(
      `[BUG-004][ASSEMBLER-GUARD] assemblePublicResponse called without a valid ` +
      `authority object — failing closed (returning null). ` +
      `Callers must pass makePublicationAuthority(null, null) for unknown authority.`,
    );
    return null;
  }
  // BUG-004: Enforce bodyPermission uniformly at the assembler boundary.
  // If bodyPermission is "none", suppress the answer UNLESS state is "withheld":
  //   - "withheld" exception: synthesizedAnswer IS the canonical withheld envelope
  //     (Task #1149 Block F); it must flow regardless of permission so callers
  //     receive the standardized "cannot release" notification.
  //   - All other "none" causes — blocking reason code (WITHHELD_*/HARDLOCK_*),
  //     null state (unknown authority), failed state — suppress the body.
  //     Null/unknown authority must never emit answer text (fail-closed).
  // "full" and "partial" permission pass through unchanged.
  const effectiveAnswer = (authority.bodyPermission === "none" && authority.state !== "withheld")
    ? null
    : synthesizedAnswer;
  // BUG-004 modeState: use options.modeState for pickEffectiveMode when provided,
  // so that body-permission authority (authority.state from publicationState column)
  // and behavioural mode routing (modeState from finalStatus/delivery_tier) can
  // diverge independently. Falls back to authority.state when not provided.
  const effectiveModeState = "modeState" in (options ?? {})
    ? (options!.modeState ?? null)
    : authority.state;
  const mode = pickEffectiveMode(assessment, effectiveModeState);
  const generator = generators.get(mode);
  if (!generator) return null;
  const draft = generator.generate(assessment, effectiveAnswer);
  draft.confidencePosture = MODE_TO_POSTURE[mode];
  return finalizeResponse(
    draft,
    assessment,
    options?.disagreementResolution,
    options?.calibrationProfile ?? null,
    options?.bestDecisionPayload ?? null,
    options?.truthIntegrity ?? null,
    options?.confidenceResolution ?? null,
    options?.userInputText ?? undefined,
    options?.canonicalDecisionLocked ?? null,
  );
}

/**
 * Bypass the feature flag for tests / adapters that want to assemble a
 * PublicResponse from a known assessment + answer regardless of runtime
 * flag state. Still applies content filters.
 */
export function assemblePublicResponseUnflagged(
  assessment: InternalAssessment,
  synthesizedAnswer: string | null,
  /** BUG-004: Required canonical authority — same enforcement as assemblePublicResponse.
   *  Pass makePublicationAuthority(null, null) when authority is genuinely unknown;
   *  mode selection falls back to assessment-driven routing (not advisory fail-open). */
  authority: PublicationAuthority,
  options?: AssembleOptions,
): PublicResponse {
  // BUG-004: Same uniform enforcement and modeState separation as assemblePublicResponse.
  const effectiveAnswer = (authority.bodyPermission === "none" && authority.state !== "withheld")
    ? null
    : synthesizedAnswer;
  const effectiveModeState = "modeState" in (options ?? {})
    ? (options!.modeState ?? null)
    : authority.state;
  const mode = pickEffectiveMode(assessment, effectiveModeState);
  const generator = generators.get(mode)!;
  const draft = generator.generate(assessment, effectiveAnswer);
  draft.confidencePosture = MODE_TO_POSTURE[mode];
  return finalizeResponse(
    draft,
    assessment,
    options?.disagreementResolution,
    options?.calibrationProfile ?? null,
    options?.bestDecisionPayload ?? null,
    options?.truthIntegrity ?? null,
    options?.confidenceResolution ?? null,
    options?.userInputText ?? undefined,
    options?.canonicalDecisionLocked ?? null,
  );
}

function pickEffectiveMode(
  assessment: InternalAssessment,
  canonicalState: import("@shared/terminal-state").TerminalState | null | undefined,
): ResponseMode {
  const fromCanonical = modeFromCanonicalState(canonicalState ?? null);
  if (fromCanonical) {
    const fromAssessment = selectResponseMode(assessment);
    if (fromAssessment !== fromCanonical) {
      console.log(
        `[PUBLIC-FALLBACK] mode override canonical=${canonicalState} assessment-band=${assessment.answerability} chose=${fromCanonical}`,
      );
    }
    return fromCanonical;
  }
  return selectResponseMode(assessment);
}

/**
 * Task #964: Run the disagreement detector against the assessment's preserved
 * top-two candidates and attach the resulting block to the response when the
 * detector returns a sanitized record. The block is suppressed silently in
 * every other case (rare-signal rule). Disagreement attachment alone never
 * downgrades publication tier — the assembler's existing collapse rule is
 * what handles unpublishable answers.
 */
function attachDisagreementIfWarranted(
  response: PublicResponse,
  assessment: InternalAssessment,
  resolutionInput?: { resolution?: string | null; decisiveFactor?: import("@shared/canonical-types").DisagreementDecisiveFactor | null },
): void {
  // Only consider disagreement when an answer is actually being published.
  if (!response.answer || response.answer.trim().length === 0) return;
  const candidates = assessment.topTwoCandidates;
  if (!candidates || candidates.length === 0) return;
  const detection = detectMaterialDisagreement({
    candidates,
    finalAnswer: response.answer,
    resolution: resolutionInput?.resolution ?? null,
    decisiveFactor: resolutionInput?.decisiveFactor ?? null,
  });
  if (detection.record) {
    response.disagreement = detection.record;
  }
}

/**
 * Final pass shared by both flagged + unflagged paths:
 *   1. apply evidence-vs-posture coherence (downgrade strong → qualified
 *      when evidence basis carries no verified data)
 *   2. content-filter (banned language + naked estimates)
 *   3. attach the task-#964 disagreement block when the assessment preserved
 *      two viable candidates and the detector returns a sanitized record
 *   4. enforce no-forced-answer (downgrade qualified/strong to honest_failure
 *      when answer / decisive factor / coherent action are missing); the
 *      downgrade rebuilds a minimal failure response so any disagreement
 *      attached in step 3 is dropped along with the verdict.
 */
/** Posture ordering used for the truth-integrity ceiling. Larger ordinal
 *  = stronger posture. The ceiling can never RAISE — only DOWNGRADE. */
const POSTURE_ORDINAL: Record<import("@shared/canonical-types").ConfidencePosture, number> = {
  not_enough_signal: 0,
  useful_but_conditional: 1,
  strongly_supported: 2,
};

/** Task #1153 — confidence ordering used for the truth-integrity
 *  confidence ceiling. Larger ordinal = stronger confidence. The
 *  ceiling can never RAISE — only DOWNGRADE — to mirror the posture
 *  ceiling's downgrade-only contract. */
const CONFIDENCE_ORDINAL: Record<import("@shared/truth-integrity").ConfidenceTier, number> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
};

function applyTruthIntegrityCeiling(
  response: PublicResponse,
  truthIntegrity: NonNullable<AssembleOptions["truthIntegrity"]>,
): PublicResponse {
  // ── Posture ceiling (downgrade-only) ──────────────────────────────────
  const ceilingOrd = POSTURE_ORDINAL[truthIntegrity.postureCeiling];
  const currentOrd = POSTURE_ORDINAL[response.confidencePosture];
  if (currentOrd > ceilingOrd) {
    response.confidencePosture = truthIntegrity.postureCeiling;
  }

  // ── Task #1153: confidence ceiling (downgrade-only) ────────────────────
  // Track the surviving confidence tier on the public response so
  // downstream consumers can downgrade further but never raise above
  // the gate's ceiling. The starting tier is the one named by the
  // gate; if a previously assembled response carried a stronger tier
  // (e.g. via legacy adapters in tests) we clamp it down here.
  const ceilingConfOrd = CONFIDENCE_ORDINAL[truthIntegrity.confidenceTier];
  const existingTier = response.truthIntegrity?.confidenceTier;
  const existingOrd =
    existingTier !== undefined ? CONFIDENCE_ORDINAL[existingTier] : ceilingConfOrd;
  const clampedOrd = Math.min(existingOrd, ceilingConfOrd);
  const clampedTier = (Object.keys(CONFIDENCE_ORDINAL) as Array<
    import("@shared/truth-integrity").ConfidenceTier
  >).find((k) => CONFIDENCE_ORDINAL[k] === clampedOrd) ?? truthIntegrity.confidenceTier;

  // Strip internal-only diagnostic fields before attaching the
  // metadata to the public response. The fields stripped here are
  // consumed inside the request handler / audit tooling and have no
  // place on the externally visible payload:
  //   - `publicFallback`: feeds the [PUBLIC-FALLBACK] log line.
  //   - `synthOutputClass` (Task #1164): lets the persona-stress audit
  //     distinguish a real synth output from the legacy ADES abstain
  //     template; not part of the public canonical contract.
  //   - `withholdReasonCode` (Task #1223): admin-only diagnostic that
  //     attributes each WITHHOLD verdict to one of the 6 internal
  //     gate-branch buckets. Surfaced on the admin readback via the
  //     `adaptiveIntelligence.truthIntegrityMetadata` mirror; never
  //     part of the externally visible canonical contract because it
  //     leaks gate-internal branch identifiers.
  const {
    publicFallback: _publicFallback,
    synthOutputClass: _synthOutputClass,
    withholdReasonCode: _withholdReasonCode,
    ...publicMetadata
  } = truthIntegrity.metadata;
  void _publicFallback;
  void _synthOutputClass;
  void _withholdReasonCode;
  response.truthIntegrity = { ...publicMetadata, confidenceTier: clampedTier };
  return response;
}

// ── Task #2230 (WS4): post-synthesis citation / URL grounding gate ──────────
// This assembler layer has NO runtime-collected source registry — evidence is
// carried only as categorical `EvidenceCategory` labels, never as the concrete
// list of sources gathered for THIS session. A URL or hyperlink in the public
// body therefore cannot be traced to a real collected source here, so shipping
// it would risk presenting a fabricated citation as fact. The gate strips such
// unverifiable URLs/links from every public body field. (Numeric grounding is
// enforced separately by `repairNakedEstimates` in the content-filter stage.)
// Scope is deliberately conservative — only unambiguous URLs and markdown
// hyperlinks are removed, never bare numbers or bracketed enumerations — to
// avoid destroying legitimate answer content. Pure + idempotent.
const UNBACKED_MARKDOWN_LINK = /\[([^\]]+)\]\(\s*(?:https?:\/\/|www\.)[^)]*\)/gi;
const UNBACKED_BARE_URL = /\b(?:https?:\/\/|www\.)[^\s)\]]+/gi;

export function neutralizeUnbackedCitations(s: string): { text: string; removed: number } {
  if (!s) return { text: s ?? "", removed: 0 };
  let removed = 0;
  let out = s.replace(UNBACKED_MARKDOWN_LINK, (_full, label: string) => {
    removed += 1;
    return label;
  });
  out = out.replace(UNBACKED_BARE_URL, () => {
    removed += 1;
    return "";
  });
  if (removed > 0) {
    out = out
      .replace(/\(\s*\)/g, "")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\s+([.,;:])/g, "$1")
      .trim();
  }
  return { text: out, removed };
}

/** Apply {@link neutralizeUnbackedCitations} to every public body field of a
 *  response, mutating in place. Returns the total tokens removed and whether
 *  the PRIMARY answer was gutted (non-empty → empty) by the strip — the signal
 *  the caller uses to collapse to honest_failure ("only if unsafe"). */
export function stripUnbackedCitationsFromResponse(
  r: PublicResponse,
): { answerGutted: boolean; removedTotal: number } {
  let removedTotal = 0;
  let answerGutted = false;
  const scrubOptional = (v: string | undefined): string | undefined => {
    if (v === undefined) return undefined;
    const res = neutralizeUnbackedCitations(v);
    removedTotal += res.removed;
    return res.text.trim().length > 0 ? res.text : undefined;
  };
  const scrubArray = (a: string[] | undefined): string[] | undefined => {
    if (!a) return a;
    const out: string[] = [];
    for (const item of a) {
      const res = neutralizeUnbackedCitations(item);
      removedTotal += res.removed;
      if (res.text.trim().length > 0) out.push(res.text);
    }
    return out.length > 0 ? out : undefined;
  };

  if (r.answer !== undefined) {
    const hadContent = r.answer.trim().length > 0;
    const res = neutralizeUnbackedCitations(r.answer);
    removedTotal += res.removed;
    r.answer = res.text;
    if (hadContent && r.answer.trim().length === 0) answerGutted = true;
  }
  {
    const res = neutralizeUnbackedCitations(r.confidenceReason);
    removedTotal += res.removed;
    r.confidenceReason = res.text;
  }
  r.decisiveFactor = scrubOptional(r.decisiveFactor);
  r.scopeBoundary = scrubOptional(r.scopeBoundary);
  r.whyImLeaningThisWay = scrubArray(r.whyImLeaningThisWay);
  r.whatWeakensThisAnswer = scrubArray(r.whatWeakensThisAnswer);
  r.whatYouMayBeGettingWrong = scrubArray(r.whatYouMayBeGettingWrong);
  r.whatWouldChangeThisAnswer = scrubArray(r.whatWouldChangeThisAnswer);
  r.whatINeedFromYouNext = scrubArray(r.whatINeedFromYouNext);
  if (r.disagreement) {
    const d = r.disagreement;
    const s = (x: string): string => {
      const res = neutralizeUnbackedCitations(x);
      removedTotal += res.removed;
      return res.text;
    };
    d.pathA.decision = s(d.pathA.decision);
    d.pathA.reasoning = s(d.pathA.reasoning);
    d.pathB.decision = s(d.pathB.decision);
    d.pathB.reasoning = s(d.pathB.reasoning);
    d.resolution = s(d.resolution);
  }
  return { answerGutted, removedTotal };
}

function finalizeResponse(
  draft: PublicResponse,
  assessment: InternalAssessment,
  disagreementResolution?: { resolution?: string | null; decisiveFactor?: import("@shared/canonical-types").DisagreementDecisiveFactor | null },
  calibrationProfile?: CalibrationProfileSnapshot | null,
  bestDecisionPayload?: BestDecisionPayload | null,
  truthIntegrity?: AssembleOptions["truthIntegrity"] | null,
  confidenceResolution?: AssembleOptions["confidenceResolution"] | null,
  userInputText?: string,
  canonicalDecisionLocked?: AssembleOptions["canonicalDecisionLocked"] | null,
): PublicResponse {
  if (canonicalDecisionLocked) {
    const sanitized = sanitizePublicOutput(canonicalDecisionLocked.finalAnswer);
    draft.answer = repairCorruption(sanitized);
    const citationGate = stripUnbackedCitationsFromResponse(draft);
    if (citationGate.removedTotal > 0) {
      console.log(
        `[CITATION-GATE] site=finalizeResponse.cpa_locked removed=${citationGate.removedTotal} ` +
          `answerGutted=${citationGate.answerGutted}`,
      );
    }
    return draft;
  }

  // Step 1: evidence-vs-posture coherence.
  const coherence = applyEvidenceBasis(assessment.evidenceCategories, draft.confidencePosture);
  if (coherence.evidenceBasis) {
    draft.evidenceBasis = coherence.evidenceBasis;
  }
  if (coherence.downgraded) {
    // Drop posture from strong → conditional. The qualified generator's
    // confidenceReason is more honest in that case.
    draft.confidencePosture = coherence.posture;
  }

  // Step 1b — Task #967: adaptive decision calibration.
  // Calibration may LOWER the posture cap, weaken decision strength
  // (drop decisive factor / falsifiability), and tighten the downgrade
  // threshold. It is internal-only, never user-visible, and skipped on
  // sparse / noisy data.
  const calibration = applyCalibrationToDraft(draft, assessment, calibrationProfile ?? null);

  // Step 2: content filters. Snapshot is passed so the staged-degradation
  // path inside the filter can recover a lost answer instead of collapsing.
  // Task #2366: thread userInputText for provenance-aware naked-estimate repair.
  const filtered = applyContentFilters(draft, bestDecisionPayload ?? null, userInputText);
  let response = filtered.response;

  // Step 3: attach disagreement block (rare-signal; detector decides whether
  // to surface it).
  attachDisagreementIfWarranted(response, assessment, disagreementResolution);

  // Step 3b — Task #2230 (WS4): post-synthesis citation / URL grounding gate.
  // Runs on the fully-sanitized body (content filters + naked-estimate
  // labeling have already applied) but before the verdict/ceiling gates, so
  // any unverifiable URL or hyperlink is removed from the delivered body. The
  // assembler cannot trace a citation to a source collected for this session
  // (no source registry at this layer), so an unbacked URL is stripped rather
  // than shipped. If the strip guts the primary answer, we collapse to
  // honest_failure — it is unsafe to present an emptied verdict. Flag-gated.
  if (featureFlags.failedChecksConsequencesV1) {
    const citationGate = stripUnbackedCitationsFromResponse(response);
    if (citationGate.removedTotal > 0) {
      console.log(
        `[CITATION-GATE] site=finalizeResponse removed=${citationGate.removedTotal} ` +
          `answerGutted=${citationGate.answerGutted}`,
      );
    }
    if (citationGate.answerGutted) {
      response = downgradeToHonestFailure(
        response,
        assessment,
        "The drafted answer relied on citations or links that could not be traced to a source gathered for this request — withholding rather than presenting unverifiable references as fact.",
      );
    }
  }

  // Step 4: no-forced-answer rule.
  // Engaged only when the synthesizer participated in the new artifact-
  // intelligence pipeline (i.e. supplied at least one task-#965 candidate
  // signal). Legacy callers that don't surface candidates keep their
  // pre-#965 behavior; the gate cannot manufacture signal where none was
  // produced.
  if (artifactIntelligenceEngaged(assessment)) {
    const gate = passesNoForcedAnswer(response);
    if (!gate.ok) {
      // Task #989: before downgrading, try to rebuild the failing fields
      // from the snapshot. We only block the downgrade when literal
      // recovery succeeds AND the gate then re-passes.
      const recovered = applySnapshotRecoveryToResponse(response, bestDecisionPayload ?? null);
      if (recovered) {
        const reGate = passesNoForcedAnswer(recovered);
        if (reGate.ok) {
          console.log(`[PIPELINE-PRESERVE] no-forced-answer gate satisfied after snapshot recovery — downgrade prevented`);
          response = recovered;
        } else {
          console.log(`[PIPELINE-PRESERVE] no-forced-answer gate still failing after snapshot recovery (${reGate.reason}) — proceeding with downgrade`);
          response = downgradeToHonestFailure(response, assessment, gate.reason);
        }
      } else {
        response = downgradeToHonestFailure(response, assessment, gate.reason);
      }
    }
  }

  // Step 4b — Task #967: tighten downgrade threshold. When calibration
  // says this context is historically unreliable, any qualified outcome
  // collapses to honest_failure. We never collapse already-honest_failure
  // (no-op) and we never re-raise (the cap is already enforced).
  if (calibration.applied && calibration.tightenDowngrade) {
    if (response.confidencePosture !== "not_enough_signal") {
      response = downgradeToHonestFailure(
        response,
        assessment,
        "Calibration: prior runs in comparable contexts have not held up — withholding a confident verdict.",
      );
    }
  }

  // Step 5 — Task #1149: truth-integrity ceiling. Runs LAST so every
  // upstream downgrade has already been applied. The gate's posture is
  // a strict ceiling: if downstream landed on something stronger than
  // the gate authorised (rare — should not happen with a well-behaved
  // pipeline) we downgrade. Metadata is always attached.
  if (truthIntegrity) {
    response = applyTruthIntegrityCeiling(response, truthIntegrity);
  }

  // Step 6 — Task #1253: Confidence-Aligned Resolution Layer. Pure,
  // non-authoritative presentation. Runs only when the caller supplies
  // canonical context (locked finalPublicAnswer, certificate fields,
  // publication state). Public-safe projection is attached to
  // response.presentation; the full result (incl. admin-only
  // resolutionRejectedReason) is delivered to the caller's onResult
  // sink for the admin diagnostic surface.
  if (confidenceResolution) {
    const { onResult, ...formatterInput } = confidenceResolution;
    const result = applyConfidenceAlignedResolution({
      ...formatterInput,
      publicSafetyValidator: buildAssemblerPublicSafetyValidator(userInputText),
    });
    if (onResult) onResult(result);
    response.presentation = toPublicConfidenceResolution(
      result,
    ) as PublicResponse["presentation"];

    // Task #2230 (WS4): the Step 3b citation/URL gate ran before this
    // presentation projection existed. `presentation.resolvedPublicAnswer` is
    // public-rendered when `resolutionApplied` is true, so an unbacked URL here
    // would bypass Step 3b and still ship. Scrub the public presentation body on
    // the same terms — the assembler has no source registry, so a URL that
    // cannot be traced to a source collected for this session is removed.
    if (featureFlags.failedChecksConsequencesV1 && response.presentation) {
      const presentationBody = response.presentation.resolvedPublicAnswer ?? "";
      if (presentationBody) {
        const scrubbed = neutralizeUnbackedCitations(presentationBody);
        if (scrubbed.removed > 0) {
          response.presentation.resolvedPublicAnswer = scrubbed.text;
          console.log(
            `[CITATION-GATE] site=finalizeResponse.presentation removed=${scrubbed.removed}`,
          );
        }
      }
    }

    // Task #2229 (WS2): explicit confidence threshold policy.
    // resolutionMode drives the commit-vs-hedge decision downgrade-only:
    //   "certified_final_answer"         → High confidence → earned commit (no cap)
    //   "advisory_best_supported_answer" → Medium         → cap at useful_but_conditional
    //   "none"                           → Low            → cap at useful_but_conditional
    // Runs AFTER truth-integrity ceiling so all upstream downgrades are
    // already applied; this is a final safety net for callers that engage
    // the resolution layer without a full truth-integrity gate.
    if (result.resolutionMode !== "certified_final_answer") {
      const postureOrd = POSTURE_ORDINAL[response.confidencePosture];
      const hedgeOrd = POSTURE_ORDINAL["useful_but_conditional"];
      if (postureOrd > hedgeOrd) {
        response.confidencePosture = "useful_but_conditional";
        console.log(
          `[ASSEMBLER] Confidence threshold policy: resolutionMode=${result.resolutionMode}` +
          ` caps posture at useful_but_conditional`,
        );
      }
    }
  }

  return response;
}

/** Build a validator that mirrors stages 1–4 of the assembler's
 *  SIX_STAGE_FILTER_PIPELINE so the resolution layer cannot ship a
 *  resolved body that would have been rejected on `answer`.
 *
 *  Task #2366: accepts optional `userInputText` so user-stated values
 *  in the resolved body are not labeled as model estimates. */
function buildAssemblerPublicSafetyValidator(userInputText?: string) {
  return (s: string) => {
    const stage1 = sanitizePublicOutput(s);
    const stage2 = repairCorruption(stage1);
    const stage3 = repairNakedEstimates(stage2, userInputText);
    const candidate = stage3.text;
    const banned = containsBannedLanguage(candidate);
    if (banned) return { ok: false, reason: `banned_language:${banned.match.slice(0, 40)}` };
    // Use fully-labeled text for the gate check (same pattern as scrubString)
    // so user-stated unlabeled values don't falsely reject the resolved body.
    const _checkText = userInputText !== undefined ? repairNakedEstimates(stage2).text : candidate;
    const naked = containsNakedEstimate(_checkText);
    if (naked) return { ok: false, reason: `naked_estimate:${naked.match.slice(0, 40)}` };
    return { ok: true, sanitized: candidate };
  };
}

/** Apply calibration caps to a draft response in place. Returns the
 *  decision (whether anything was applied + which signals fired) for
 *  test introspection and emits an internal-only telemetry log line
 *  with context_key, signals, applied/skipped reason, and resulting
 *  ceilings. Mutates `draft` only when calibration is applied. */
export function applyCalibrationToDraft(
  draft: PublicResponse,
  assessment: InternalAssessment,
  profile: CalibrationProfileSnapshot | null,
): CalibrationApplication {
  const evidence = evidenceCompositionFromAssessment(assessment);
  const reversibility = assessment.recommendedActionReversibility ?? null;
  const hasMaterialDisagreement = Array.isArray(assessment.topTwoCandidates)
    && assessment.topTwoCandidates.length >= 2;
  const priorPosture = draft.confidencePosture;
  const decision = deriveCalibrationApplication(
    profile,
    {
      evidence,
      reversibility,
      hasMaterialDisagreement,
    },
    priorPosture,
  );

  if (decision.applied) {
    // Apply posture cap (downgrade only — never raises).
    if (decision.postureCap) {
      draft.confidencePosture = decision.postureCap;
    }
    // Weaken decision strength: drop decisive factor + falsifiability so
    // the rendered output reads less assertively. We never modify reasoning
    // or content fields.
    if (decision.weakenDecisionStrength) {
      if (draft.decisiveFactor !== undefined) delete draft.decisiveFactor;
      if (draft.falsifiability !== undefined) delete draft.falsifiability;
    }
  }

  // Internal telemetry — never surfaced to the user. Captures the four
  // required fields: context_key, computed signals, applied/skipped
  // reason, and the resulting posture cap + weakened/tightened flags.
  emitCalibrationTelemetry({
    contextKey: profile?.contextKey ?? null,
    priorPosture,
    decision,
  });

  return decision;
}

interface CalibrationTelemetry {
  contextKey: string | null;
  priorPosture: ConfidencePosture;
  decision: CalibrationApplication;
}

function emitCalibrationTelemetry(t: CalibrationTelemetry): void {
  const signalSummary = t.decision.signals
    .map(s => `${s.id}:${s.direction}(${s.capReduction.toFixed(2)})`)
    .join(",");
  const finalPosture = t.decision.applied && t.decision.postureCap
    ? t.decision.postureCap
    : t.priorPosture;
  console.log(
    `[CALIBRATION] context_key=${t.contextKey ?? "<none>"}` +
    ` applied=${t.decision.applied} reason=${t.decision.reason}` +
    ` prior_posture=${t.priorPosture} final_posture=${finalPosture}` +
    ` weaken_decision_strength=${t.decision.weakenDecisionStrength}` +
    ` tighten_downgrade=${t.decision.tightenDowngrade}` +
    ` signals=[${signalSummary || "none"}]`,
  );
}

/** Derive evidence-composition fractions from the InternalAssessment.
 *  Returns null when the categories array is missing/empty. */
function evidenceCompositionFromAssessment(
  assessment: InternalAssessment,
): { verified: number; assumptions: number; inferred: number } | null {
  const cats = assessment.evidenceCategories;
  if (!Array.isArray(cats) || cats.length === 0) return null;
  let v = 0, a = 0, i = 0;
  for (const c of cats) {
    if (c === "verified_data") v += 1;
    else if (c === "assumptions") a += 1;
    else if (c === "inferred_patterns") i += 1;
  }
  const total = v + a + i;
  if (total === 0) return null;
  return { verified: v / total, assumptions: a / total, inferred: i / total };
}

function artifactIntelligenceEngaged(a: InternalAssessment): boolean {
  return (
    typeof a.decisiveFactorCandidate === "string" ||
    typeof a.scopeBoundaryCandidate === "string" ||
    Array.isArray(a.evidenceCategories) ||
    a.recommendedActionReversibility !== undefined ||
    a.falsifiabilityCandidate !== undefined ||
    a.boundaryRequired !== undefined
  );
}

/**
 * Task #989 — single shared recovery chokepoint for the assembler.
 * Returns a copy of `response` with conclusion / action / rationale
 * fields literally rebuilt from the snapshot, OR null when the snapshot
 * cannot defensibly restore the missing field. Never paraphrases.
 */
function applySnapshotRecoveryToResponse(
  response: PublicResponse,
  payload: BestDecisionPayload | null,
): PublicResponse | null {
  if (!payload) return null;
  const recovery = recoverFromSnapshot(payload);
  if (!recovery.recoverable) return null;
  const out: PublicResponse = { ...response };
  let mutated = false;
  if ((!out.answer || out.answer.length === 0) && recovery.answer) {
    out.answer = recovery.answer;
    mutated = true;
  }
  if ((!out.confidenceReason || out.confidenceReason.length === 0) && recovery.confidenceReason) {
    out.confidenceReason = recovery.confidenceReason;
    mutated = true;
  }
  if (!out.decisiveFactor && recovery.decisiveFactor) {
    out.decisiveFactor = recovery.decisiveFactor;
    mutated = true;
  }
  return mutated ? out : null;
}

function downgradeToHonestFailure(
  prior: PublicResponse,
  assessment: InternalAssessment,
  reason: string,
): PublicResponse {
  const downgraded: PublicResponse = {
    confidencePosture: "not_enough_signal",
    confidenceReason: reason,
  };
  // Preserve any fields that still help the user understand what blocked the
  // answer — but drop verdict-bearing signals (decisive factor, scope,
  // reversibility, falsifiability, disagreement) so the downgrade reads
  // honestly.
  if (prior.whatWeakensThisAnswer) downgraded.whatWeakensThisAnswer = prior.whatWeakensThisAnswer;
  if (prior.whatYouMayBeGettingWrong)
    downgraded.whatYouMayBeGettingWrong = prior.whatYouMayBeGettingWrong;
  if (prior.whatWouldChangeThisAnswer)
    downgraded.whatWouldChangeThisAnswer = prior.whatWouldChangeThisAnswer;
  if (prior.whatINeedFromYouNext) {
    downgraded.whatINeedFromYouNext = prior.whatINeedFromYouNext;
  } else if (assessment.missingInputs.length > 0) {
    downgraded.whatINeedFromYouNext = assessment.missingInputs.slice(0, 3);
  }
  return downgraded;
}

export type { PublicResponse, ConfidencePosture, InternalAssessment };
export { inspectStrings };
